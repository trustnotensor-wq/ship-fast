# Showcase video reaction audio

This specification extends the video composition contract in [PRODUCT-SPEC.md](PRODUCT-SPEC.md#video-flywheel--dwell-telemetry).

The English reaction voice clips in the 17-second vertical showcase video must end cleanly, without broadband noise after either spoken line. The manifest durations must match the usable clip lengths so the composition does not play discarded tail audio.

Evidence: the supplied MP4 had noise near 5.5s and 14.5s. The noisy tails were isolated in `reaction-en-line1.mp3` and `reaction-en-line2.mp3`; the trimmed assets and manifest were inspected, and a corrected MP4 was delivered. The corrected output measured approximately -91 dB mean volume in both formerly noisy windows. A new production render remains **Not proven**.
