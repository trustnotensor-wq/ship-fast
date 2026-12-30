#!/bin/sh
#
# Stage the system binaries the video pipeline needs into /app/.runtime so
# they survive into the slim run image.
#
# Why this exists: nixpacks hoists every phase's `aptPkgs` into a single
# `RUN apt-get install` on the BUILD image, but `[start] runImage` +
# `onlyIncludeFiles` copies ONLY the listed /app paths into the run image —
# everything installed under /usr, /lib and /etc is discarded. The previous
# fix moved the packages into `[phases.apt]`, which is not a nixpacks key
# (the real key is `aptPkgs`), so nixpacks silently dropped the whole list
# and emitted `# apt phase / # noop`. Net effect: ffmpeg, the Chromium
# shared-lib set and every font have never been present in the run image,
# and video capture died with `/bin/sh: 1: ffprobe: not found`.
#
# Running the install at build time (not container start) is what keeps cold
# boot at ~0s: this copies once into an image layer, it never runs per boot.
#
# Everything below lands under /app/.runtime, which `[start] onlyIncludeFiles`
# carries into the run image, and `[start] cmd` points PATH / LD_LIBRARY_PATH
# / FONTCONFIG_PATH at it.
#
# Runs in the nixpacks BUILD image (Ubuntu), where apt-get has already run.
set -eu

R=/app/.runtime

# Chromium's shared-library set. Playwright's browser binaries ship in
# pw-browsers but their system libraries do not, and Remotion's compositor is
# a headless Chrome that needs the same set.
CHROMIUM_PKGS="libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libatspi2.0-0t64"

rm -rf "$R"
mkdir -p "$R/bin" "$R/lib" "$R/etc/fonts" "$R/share"

# ─── ffmpeg + ffprobe ──────────────────────────────────────────────────────
# capture-agent-video.ts shells out to bare `ffmpeg`/`ffprobe` via execSync,
# so a directory on PATH is all that is needed.
cp -L /usr/bin/ffmpeg /usr/bin/ffprobe "$R/bin/"

# ─── Shared libraries ──────────────────────────────────────────────────────
# Complete closure: everything ffmpeg/ffprobe resolve at runtime, plus every
# library file the Chromium packages installed. Flattened by real filename
# into one directory so LD_LIBRARY_PATH stays a single path.
{
	# ldd gives the full transitive closure for the two binaries.
	ldd "$R/bin/ffmpeg" "$R/bin/ffprobe" 2>/dev/null ||
		true
	# dpkg -L gives the Chromium libs, which Remotion's compositor dlopens.
	for pkg in $CHROMIUM_PKGS; do
		dpkg -L "$pkg" 2>/dev/null || true
	done
} | grep -oE '/[^ ]+\.so[^ ]*' | sort -u |
	while read -r so; do
		# glibc and the C/C++ runtime must come from the RUN image, never from
		# this directory: the build image (Ubuntu Noble, glibc 2.39) is newer
		# than the run image (trixie-slim, glibc 2.41 handles it), and a staged
		# libc.so.6/libstdc++ wins LD_LIBRARY_PATH over the image copy — node
		# then dies with `__tunable_is_initialized … GLIBC_PRIVATE` and the
		# container exits 127 at boot. Everything else (avcodec, nss, cups…)
		# resolves fine against the run image's newer glibc.
		case "${so##*/}" in
			libc.so*|libc-*.so*|ld-linux*|ld-*.so*|libm.so*|libmvec*|\
			libpthread*|libdl*|librt*|libresolv*|libnsl*|libutil*|libanl*|\
			libgcc_s*|libstdc++*|libnss_files*|libnss_dns*|libnss_compat*|\
			libBrokenLocale*|libthread_db*|libmemusage*|libpcprofile*|libSegFault*)
				continue
				;;
		esac
		if [ -f "$so" ]; then
			cp -Ln "$so" "$R/lib/" 2>/dev/null || true
		fi
	done

# Hard assert: if libc ever sneaks into the staging dir the run image will not
# boot (exit 127). Fail the build here rather than at container start.
if [ -e "$R/lib/libc.so.6" ]; then
	echo "stage-runtime-deps: glibc must not be staged — see comment above" >&2
	exit 1
fi

# fontconfig + fonts. The slim run image ships zero fonts, so without these every
# generated site renders as tofu boxes inside the Remotion composition.
cp -RL /etc/fonts/. "$R/etc/fonts/" 2>/dev/null || true
cp -RL /usr/share/fonts/. "$R/share/" 2>/dev/null || true

# Patch fonts.conf to point at the staged font directory instead of /usr/share/fonts
# (which doesn't exist in the slim run image). Without this, fontconfig finds zero
# fonts and Chromium renders no text glyphs — CTA text, prompt text, and the brand
# logo all render as blank space.
if [ -f "$R/etc/fonts/fonts.conf" ]; then
	sed -i 's|/usr/share/fonts|'"$R"'/share|g' "$R/etc/fonts/fonts.conf"
	sed -i 's|/usr/local/share/fonts|'"$R"'/share|g' "$R/etc/fonts/fonts.conf"
fi

# ─── Fail the build loudly, never silently ─────────────────────────────────
# The whole point of this script is that a missing binary must break the image
# build, not surface as a runtime `ffprobe: not found` in a Slack error
# thread days later.
"$R/bin/ffmpeg" -hide_banner -version >/dev/null
"$R/bin/ffprobe" -hide_banner -version >/dev/null

# The two capabilities capture-agent-video.ts actually depends on. If either
# is missing the capture fails at runtime, so assert them here instead.
"$R/bin/ffmpeg" -hide_banner -encoders 2>/dev/null | grep -q 'libx264' || {
	echo "stage-runtime-deps: staged ffmpeg cannot encode libx264" >&2
	exit 1
}
"$R/bin/ffmpeg" -hide_banner -filters 2>/dev/null | grep -qw crop || {
	echo "stage-runtime-deps: staged ffmpeg is missing the crop filter" >&2
	exit 1
}

# Assert fontconfig resolves at least one font against the patched config.
# Without this, Chromium in the run image renders no text glyphs (invisible CTA,
# prompt text, logo) and the failure is only visible in the final video.
FONTCONFIG_PATH="$R/etc/fonts" fc-list 2>/dev/null | grep -q . || {
	echo "stage-runtime-deps: fontconfig finds zero fonts — check fonts.conf <dir> paths" >&2
	exit 1
}

echo "stage-runtime-deps: staged $(du -sh "$R" | cut -f1) into $R"
