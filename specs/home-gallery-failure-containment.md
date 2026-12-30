# Homepage gallery failure containment

The optional homepage gallery must not replace the generation form with the root error page when its query throws. The gallery shows an explicit unavailable message and a retry button. Retrying resets only the gallery boundary; it must preserve the user's brief and the surrounding authentication and generation flow. Successful gallery content, loading, and empty states retain their existing behavior.

## Implementation

`HomeGallerySection` wraps its query-owning child in the existing `PreviewErrorBoundary`. `useHomeGalleryRetry` supplies a local reset key. Errors remain reported through the existing exception reporter. Retry does not invalidate Convex's shared cache or repair a backend query.

## Evidence — 2026-09-25

- Parent ran `/tmp/verify-home-gallery-production.tsx` against the production component and hook. With Convex/router/logging mocked: repeated query failures stayed within the explicit fallback; retry reran the child; eventual success restored existing empty-gallery and View all content; the sibling textarea DOM node and changed value survived.
- Parent opened the normal homepage in the existing Comet tab and generated Tideform (`kh77nwt9a8btdwwn1xjdvz1ngd8f2z2r`). The live gallery query was succeeding at that point. This proves the successful homepage integration, not live failure/recovery or a backend fix.
- The earlier observed live `InvalidCursor` is not claimed resolved by this frontend change. No Convex deployment was performed for this change.
