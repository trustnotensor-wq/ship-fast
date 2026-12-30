/**
 * Translation cache stub.
 *
 * `useEditController` calls `setCachedTranslation` to warm the cache
 * after an inline edit produces a translated variant. This stub keeps
 * the call site working as a no-op until the editing layer is rebuilt
 * on HTML patterns.
 */
export function setCachedTranslation(
  _locale: string,
  _sourceText: string,
  _translation: string,
): void {
  // no-op
}
