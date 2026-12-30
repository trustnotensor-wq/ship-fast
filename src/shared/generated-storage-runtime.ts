export type GeneratedStorageRuntimeOptions = {
  localStorage?: Record<string, string>
  sessionStorage?: Record<string, string>
  bridgeId?: string
}

const serializeOptions = (options: GeneratedStorageRuntimeOptions): string =>
  JSON.stringify(JSON.stringify(options))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

/** Install before authored scripts; an opaque-origin iframe cannot access Web Storage. */
export const injectGeneratedStorageRuntime = (
  html: string,
  options: GeneratedStorageRuntimeOptions = {},
): string => {
  const source = html.replace(
    /<script\b[^>]*\bdata-ship-fast-storage-runtime(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?[^>]*>[\s\S]*?<\/script\s*>/gi,
    '',
  )
  const script = `<script data-ship-fast-storage-runtime>
(() => {
  const options = JSON.parse(${serializeOptions(options)});
  const install = (name, kind, initial) => {
    try {
      const native = window[name];
      if (native && typeof native.getItem === 'function') {
        native.getItem('__ship_fast_storage_probe__');
        return;
      }
    } catch (_) {}
    const entries = new Map(Object.entries(initial || {}).map(([key, value]) => [key, String(value)]));
    // LogRocket's own keys (the preview recorder: '_lr_…', '__lr_…') are not
  // the site's state and never sync to the dashboard.
  const isRecorderKey = (key) => /^_{1,2}lr_/.test(key);
  const notify = () => {
      if (!options.bridgeId || window.parent === window) return;
      window.parent.postMessage({ type: 'ship-fast-storage-change', bridgeId: options.bridgeId, kind, entries: Array.from(entries).filter(([key]) => !isRecorderKey(key)) }, '*');
    };
    const storage = {
      get length() { return entries.size; },
      key(index) { return Array.from(entries.keys())[Number(index) >>> 0] ?? null; },
      getItem(key) { return entries.get(String(key)) ?? null; },
      setItem(key, value) {
        key = String(key);
        value = String(value);
        if (entries.get(key) === value && entries.has(key)) return;
        entries.set(key, value);
        if (!isRecorderKey(key)) notify();
      },
      removeItem(key) { key = String(key); if (entries.delete(key) && !isRecorderKey(key)) notify(); },
      clear() { if (entries.size) { entries.clear(); notify(); } },
    };
    try { Object.defineProperty(window, name, { configurable: true, value: storage }); } catch (_) {}
  };
  install('localStorage', 'local', options.localStorage);
  install('sessionStorage', 'session', options.sessionStorage);
})();
</script>`
  const firstScript = source.search(/<script\b/i)
  const head = /<head\b[^>]*>/i.exec(source)
  const headEnd = head ? head.index + head[0].length : -1
  const doctype = /^\s*<!doctype\b[^>]*>/i.exec(source)
  const insertion =
    headEnd >= 0 && (firstScript < 0 || headEnd <= firstScript)
      ? headEnd
      : firstScript >= 0
        ? firstScript
        : (doctype?.[0].length ?? 0)
  return `${source.slice(0, insertion)}${script}${source.slice(insertion)}`
}
