/**
 * Stored preview images are JPEG thumbnails (800×500, shot from the settled
 * page by `captureSiteScreens`); images stored before that are PNG. The
 * bytes say which — the response and the upload label them accordingly.
 */
export const previewImageContentType = (
  bytes: Uint8Array,
): 'image/jpeg' | 'image/png' =>
  bytes.length > 2 &&
  bytes[0] === 0xff &&
  bytes[1] === 0xd8 &&
  bytes[2] === 0xff
    ? 'image/jpeg'
    : 'image/png'
