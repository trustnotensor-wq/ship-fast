# Reject unrendered parenthesized JSX maps

Generated raw HTML must not publish a JSX map expression as page content. The existing fatal `jsx_map_syntax_leak` classification now also recognizes a parenthesized identifier callback when its expression wraps actual DOM elements between the opening map text and closing `))}` text.

The helper merges adjacent text nodes before matching, including entity-decoded arrows. It excludes scripts, styles, preformatted/code examples, and inert templates. Existing unparenthesized detection remains unchanged. This is a narrow detector, not a general JSX compiler, framework validator, or proof that every template leak is caught.

## Evidence — 2026-09-25

- Parent observed literal JSX and a broken `${img.alt}` image in fresh Comet session `kh79ks06cp6xfr2qvj81sfw70d8f2zrr`. The retained 37700-byte source is `/tmp/tideform-navigation-fixed.html`. Before this change, the actual validator returned no fatal issues for it.
- Parent ran `/tmp/verify-jsx-map-production.ts`: 15 validator cases passed; the actual broken artifact now receives fatal `jsx_map_syntax_leak`. Prior retained Atlas and Tideform artifacts do not gain this issue. Code examples, executable scripts, comments, inert templates, escaped tutorial text, and the covered Vue/Svelte forms remain unaffected by the new detector.
- Parent ran `/tmp/verify-runner-jsx-rejection.ts` against the actual production runner with mocked provider/media responses. The first response was the actual broken artifact; the sibling was a working counter fixture. The runner logged the fatal rejection and persisted only the valid sibling, with two model requests and one completion callback.
- Existing persisted bad output was not rewritten. This verification does not establish universal generation quality, provider reliability, or an under-12-second end-to-end guarantee.
