# Generated email validator repair

Date: 2026-09-25

## Requirement

A generated form must not reject ordinary valid email addresses because its model emitted doubled escapes in a JavaScript regular-expression literal. Preserve authored validation, local draft behavior, and unrelated scripts.

## Implemented boundary

`repairGeneratedEmailValidation` parses executable inline scripts with Acorn and repairs only two observed doubled-escape versions of the common anchored, non-whitespace email pattern: the character-class orders `[^\\s@]` and `[^@\\s]`. The literal must have no flags and be directly used by `.test()` with one argument. It must either appear in an affirmative `&&` condition with an explicit equality to `email`, or test a direct, noncomputed, nonoptional `.email` property on a simple identifier, such as `d.email`. The latter path also excludes optional calls. This does not broaden matching to arbitrary regexes, email-like variable names, computed property access, or constructors.

Other regexes, regex constructors, strings, comments, nonmatching conditions, external scripts, inert template/noscript content, JSON/plain-text scripts and nomodule scripts remain unchanged. A document with no matching repair is returned byte-for-byte. The repair is idempotent and does not execute authored code.

The shared `repairInteractiveCompleteness` path applies the repair to homepage and subpage output before persistence and records `repaired_email_validator_escaping`. This is a narrow correction, not general email-address validation or an automatic migration of previously persisted sites.

## Observed verification

- Parent-observed actual fresh Fieldwork Contact page, session `kh73gg0rp6a24gyw8vs6j5xyj98f2jb9`: Comet rejected `alex@example.com` in a complete form and focused Email. Its original input autosave still existed; the failure was validation and success feedback.
- `bun /tmp/verify-email-validation-production.ts`: actual production helper and retained authored form; four valid addresses accepted, six malformed addresses rejected, budget validation preserved, eight unrelated-code cases and seven inert-container cases preserved, idempotence passed.
- `bun /tmp/verify-email-validation-integration.ts`: actual shared repair path produced the corrected form and recorded its repair marker.
- `bun /tmp/verify-subpage-email-validation.ts`: actual subpage orchestration with the untouched failing Contact artifact supplied as a fake model response; one repaired completion callback, one result, no warnings. The callback artifact's authored form accepted the valid address.
- Parent-observed existing Comet tab, standalone artifact produced by the shared repair path: the same complete form displayed “Your enquiry has been saved locally as a draft. It has not been sent.” Reload restored all five values. `not-an-email` remained rejected with Email focused; restoring `alex@example.com` restored success feedback.

Commands were bounded to five seconds. Evidence: `/tmp/fieldwork-email-repair-native.json`, `/tmp/fieldwork-contact-email-integrated.html`, `/tmp/fieldwork-contact-email-orchestrated.html`, and the named scratch fixtures.

## Limits

The lightweight authored pattern still permits some invalid addresses, including a backslash in the domain. This repair does not broaden validation semantics, rewrite the form, or certify all generated forms. Both original saved Fieldwork artifacts were retained unchanged. The first narrowly guarded repair was followed by a real generation that exposed the second, reordered variant; that failure motivated the extension below. A fresh provider-to-Convex generation after the second-variant extension remains unproven. Native standalone verification below does not prove the sandboxed preview or persistence service.

## Second observed variant and integration evidence

The parent generated session `kh7f2v42sb5n3rcy8xph1dckxx8f2tg5` through the normal signed-in homepage. Public source retrieval saved its unchanged Contact module as `/tmp/fieldwork-refreshed-contact.html`. Parent Comet interaction filled all five fields, including `alex@example.com`, Public, and budget 150000; submission displayed “Enter a valid email” / “Please fix the highlighted fields” and focused Email. The source used the reordered doubled-escape character class inside `validate(d)` and tested `d.email`, outside the original explicit-ID guard.

The parent ported the scratch-proven minimal extension and ran `/tmp/verify-email-validation-v2-production.ts`. The review agent independently ran `rtk timeout 5 bun /tmp/verify-email-validation-v2-orchestration.ts` against the actual shared repair and actual `generateSubpagesInParallel` exports. Observed:

- The shared repair records `repaired_email_validator_escaping`.
- One fake model response, one completion callback, one returned Contact page, zero warnings. The callback HTML contains the corrected authored script.
- The raw authored form rejects the valid address and writes no draft. Both repaired paths reach the honest unsent-draft feedback; the callback form stores all five values, restores them in a fresh DOM, and saves an edited message.
- Four valid and six malformed addresses behaved as expected. Ten unrelated expression/string/regex cases and five inert HTML cases stayed unchanged. The first observed regex variant remains covered; reapplying the helper is idempotent.

The integration fixture executes the actual authored script and retained DOM. It mocks storage, focus, named form properties, reset, and Lucide availability. It supplies the captured Contact video's URL/poster as explicit fake retrieval inventory; an initial run with an empty inventory was correctly rejected before the callback. No live model, media retrieval, Convex write, native constraint-validation, or CSP claim follows from this fixture.

Retained outputs: `/tmp/fieldwork-refreshed-contact-email-v2-shared.html` and `/tmp/fieldwork-refreshed-contact-email-v2-orchestrated.html`. No migration of the original persisted page occurred.

The parent also ran the orchestration fixture and directly verified the production-helper artifact in Comet at a temporary localhost page. The same five-field input reached “Your enquiry has been saved as a draft in this browser. It has not been sent.” Reload restored all five values and displayed “Draft loaded from previous session.” The attempted native invalid-address check was interrupted by navigation away; it is not claimed as observed for this second artifact. `/tmp/fieldwork-refreshed-native-observations.json` records this boundary. The temporary public fixture was removed after navigation away.
