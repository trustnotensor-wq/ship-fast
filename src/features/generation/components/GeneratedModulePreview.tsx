import DirectPreview from '@/features/generation/components/genui/DirectPreview'
import { injectNarrowViewportRuntime } from '@/shared/narrow-viewport-runtime'
import { injectScrollBehaviorGuard } from '@/shared/scroll-behavior-guard'
import {
  injectGeneratedStorageRuntime,
  type GeneratedStorageRuntimeOptions,
} from '@/shared/generated-storage-runtime'
import { usePreviewDocumentUrl } from '@/features/generation/hooks/usePreviewDocumentUrl'
import { preloadExternalScripts } from '@/features/generation/lib/preload-external-scripts'
import { gateTailwindFirstPaint } from '@/features/generation/lib/tailwind-paint-gate'
import {
  injectPreviewHealthRuntime,
  isPreviewHealthMessage,
} from '@/features/generation/lib/preview-health-runtime'
import { reportPreviewHealth } from '@/features/generation/lib/report-preview-health'
import {
  injectPreviewRecorder,
  type PreviewRecorder,
} from '@/features/generation/lib/preview-recorder-runtime'
import { previewRecorderFor } from '@/features/logrocket/lib/preview-recorder-config'
import { isPreviewDocMissingMessage } from '@/features/generation/lib/preview-doc-missing'
import { trackLogRocketEvent } from '@/features/logrocket/client/logrocket-init'
import type { PreviewDocumentInput } from '@/features/generation/lib/preview-document-query'
import { usePreviewFrameSwap } from '@/features/generation/hooks/usePreviewFrameSwap'
import { usePreviewStorageBridge } from '@/features/generation/hooks/usePreviewStorageBridge'
import { compileStaticInlineHandlers } from '@/shared/compile-static-inline-handlers'
import { repairDeclaredColorUtilities } from '@/shared/generated-color-utilities'
import { injectGeneratedVideoRuntime } from '@/shared/generated-video-runtime'
import { deferGeneratedLucideInitialization } from '@/shared/generated-lucide-runtime'
import type {
  PreviewSelection,
  PreviewToolMode,
} from '@/features/generation/components/genui/DirectPreview'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'
import type { InspectorSelection } from '@/features/editing/element-path'
import type { TextChange } from '@/features/editing/hooks/usePropResolver'
import { LakebedSessionProvider } from '@ship-fast/lakebed/react'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { CommerceRuntimeMode } from '@/features/commerce/contracts'
import { ShipFastPreviewBadge } from '@/features/billing/components/ShipFastPreviewBadge'
import { translatePreviewBatch } from '@/features/localization/client/translate-preview-batch'
import { PreviewUrlBridgeContext } from '@/lib/preview-url-bridge'
import {
  replaceLogoInSource,
  rewriteTailwindCdn,
  SELF_HOSTED_TAILWIND_PATH,
} from '@/shared/html-shell'
import { THEME_LISTENER_SCRIPT } from '@/shared/preview-listener-scripts'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import {
  applyCachedTranslationsToHtmlSource,
  applyCachedTranslationsToSource,
  extractGeneratedSourceStrings,
  extractHtmlSourceStrings,
} from '../../../../convex/lib/session/session_translation_cache_helpers'

type BrandLogoSelection = {
  name: string
  domain?: string | null
  brandId?: string | null
  icon?: string | null
  logo?: string | null
}

type GeneratedModulePreviewProps = {
  commerceMode?: CommerceRuntimeMode
  source: string
  sourceUrl?: string | null
  sessionId?: string
  siteSpecJson?: string
  /** User's original build prompt — biases generated stock images toward the business. */
  prompt?: string
  /** Dashboard-selected logo used to replace generated brand marks in Generated blocks. */
  selectedBrandLogo?: BrandLogoSelection | null
  /** Inline image swaps to re-apply on render, keyed by image alt -> new src. */
  imageOverrides?: Record<string, string>
  /** Anonymous owner secret forwarded to /api/translate for the same-user guard. */
  anonymousOwnerSecret?: string
  /** Locale selected for the generated preview copy. */
  preferredLanguage?: string
  isDark?: boolean
  themeStyles?: ThemeStyles | null
  deviceMode?: 'desktop' | 'tablet' | 'mobile'
  previewToolMode?: PreviewToolMode
  onPreviewSelect?: (selection: PreviewSelection) => void
  editMode?: boolean
  onTextChange?: (change: TextChange) => void
  onImageChange?: (change: {
    oldSrc: string
    newSrc: string
    element: HTMLImageElement
    alt: string
  }) => void
  onElementActivate?: (element: HTMLElement, rect: DOMRect) => void
  onCommitText?: (commitEdit: () => void, cancelEdit: () => void) => void
  onSectionSelect?: (selection: InspectorSelection | null) => void
  onPreviewReady?: () => void
  onPreviewFailed?: (message: string) => void
  onPreviewTelemetry?: (telemetry: PreviewLayoutTelemetry) => void
  onEditContextChange?: (context: PreviewEditContext) => void
  /**
   * The visible frame's scroll position, from the runtime's
   * `ship-fast-preview-scroll` report (one per animation frame while the
   * visitor scrolls). `viewportHeight` is the frame's own height, so callers
   * can measure depth in screens. Replies to the parent's own scroll reads
   * (frame swap, hydration probe) are not forwarded.
   */
  onPreviewScroll?: (position: PreviewScrollPosition) => void
  preferredRoute?: string
  /** Bumped when the persisted source was patched in place (heal revisions).
   *  Triggers an in-place media refresh inside the iframe instead of a
   *  remount — async-generated images (placeholdr.dev) resolve silently. */
  mediaRevision?: number
  /**
   * postMessage bridge id for this frame. The dashboard's main preview passes
   * a deterministic id (`previewBridgeIdFor`) so the route loader can build
   * the identical document during SSR; other frames default to `useId()`.
   */
  bridgeId?: string
  /**
   * Route-derived URL serving this frame's document (see `siteDocumentUrl`).
   * Lets the frame load before `source` reaches the browser; requires
   * `bridgeId` to be the one that URL builds with.
   */
  serverDocumentUrl?: string | null
  /**
   * Dashboard previews: include the in-frame health bridge and forward its
   * reports (errors, failed assets, blank/unstyled renders) to LogRocket and
   * the server logs. Never set for published-site viewers.
   */
  reportHealth?: boolean
}

export type PreviewScrollPosition = {
  x: number
  y: number
  viewportHeight: number
}

export type PreviewEditContext = {
  activeRoute: string
  viewportHtml: string
  viewport: { width: number; height: number }
}

/**
 * Surfaces a narrow-viewport failure the injected floor could not fix.
 *
 * The telemetry has always been computed in the iframe, posted across the
 * bridge, matched by the parent handler — and then dropped, because
 * `onPreviewTelemetry` had no caller anywhere in the app. A measurement
 * nobody collects is unmeasured; this at least makes it visible while a
 * destination is chosen.
 *
 * Narrow viewports only: overlap and crushing are expected to be absent
 * there and are not meaningful signals at desktop widths.
 */
const NARROW_VIEWPORT_MAX_WIDTH = 767

const reportViewportFit = (telemetry: PreviewLayoutTelemetry): void => {
  if (telemetry.viewport.width > NARROW_VIEWPORT_MAX_WIDTH) return
  const { overflowPx, collisions, crushed } = telemetry.fit
  if (overflowPx === 0 && collisions === 0 && crushed === 0) return
  console.warn(
    `[preview] generated page does not fit ${telemetry.viewport.width}px:`,
    { overflowPx, collisions, crushed, route: telemetry.activeRoute },
  )
}

export type PreviewLayoutTelemetry = {
  activeRoute: string
  viewport: { width: number; height: number }
  firstViewport: {
    mainTopPx: number | null
    mainAreaRatio: number
    maxContentWidthRatio: number
    interactiveCount: number
  }
  documentHeightPx: number
  /**
   * Whether the page actually survives this viewport.
   *
   * `maxContentWidthRatio` above cannot answer that: it is clamped with
   * Math.min(1, …), so 426px of content in a 390px viewport reports 1.0 —
   * indistinguishable from a perfect fit. These are the unclamped facts.
   *
   * Measured after the narrow-viewport runtime has applied, so a non-zero
   * reading is a page the floor could not save.
   */
  fit: {
    /** documentElement.scrollWidth − clientWidth. 0 when the page fits. */
    overflowPx: number
    /** Text elements whose rects overlap without being nested. */
    collisions: number
    /** Text boxes under 130px broken onto 3+ lines at ~1-2 words per line. */
    crushed: number
  }
}

/** Upper bound on waiting for a hidden frame to acknowledge its scroll restore. */
const PENDING_SWAP_TIMEOUT_MS = 3_000

/** How long to wait for the visible frame to answer a live scroll read. */
const LIVE_SCROLL_TIMEOUT_MS = 250
/** requestId of the post-hydration "did you already load?" frame probe. */
const HYDRATION_LOAD_PROBE_ID = 'ship-fast-hydration-load-probe'

const normalizePreviewRoute = (route?: string | null) =>
  route?.replace(/^#\/?/, '').replace(/^\//, '').trim() ?? ''

const findInitialRoute = (source: string) => {
  const match = source.match(
    /(?:let|const|var)\s+currentPage\s*=\s*(['"])([^'"]+)\1/,
  )
  return normalizePreviewRoute(match?.[2]) || '/'
}

const supportsPreferredRoute = (source: string) =>
  /(?:let|const|var)\s+currentPage\s*=/.test(source)

type IframeInlineEditSelectionMessage = {
  bridgeId: string
  type: 'ship-fast-inline-edit-selection'
  element: { outerHTML: string; textEditable?: boolean }
  selection: InspectorSelection
}

type IframeInlineEditTextChangeMessage = {
  bridgeId: string
  type: 'ship-fast-inline-edit-text-change'
  element: { outerHTML: string }
  oldText: string
  newText: string
  occurrenceIndex: number
}

type IframePreviewEditContextMessage = {
  bridgeId: string
  type: 'ship-fast-preview-edit-context'
  context: PreviewEditContext
}

type IframePreviewLifecycleMessage = {
  bridgeId: string
  type: 'ship-fast-preview-mounted' | 'ship-fast-preview-failed'
  activeRoute?: string
  error?: string
}

type IframePreviewLayoutTelemetryMessage = {
  bridgeId: string
  type: 'ship-fast-preview-layout-telemetry'
  telemetry: PreviewLayoutTelemetry
}

export const isIframePreviewLayoutTelemetryMessage = (
  value: unknown,
): value is IframePreviewLayoutTelemetryMessage => {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  const telemetry = record.telemetry as Record<string, unknown> | undefined
  const viewport = telemetry?.viewport as Record<string, unknown> | undefined
  const firstViewport = telemetry?.firstViewport as
    | Record<string, unknown>
    | undefined
  const fit = telemetry?.fit as Record<string, unknown> | undefined
  return (
    record.type === 'ship-fast-preview-layout-telemetry' &&
    typeof record.bridgeId === 'string' &&
    typeof telemetry?.activeRoute === 'string' &&
    typeof viewport?.width === 'number' &&
    typeof viewport?.height === 'number' &&
    (typeof firstViewport?.mainTopPx === 'number' ||
      firstViewport?.mainTopPx === null) &&
    typeof firstViewport?.mainAreaRatio === 'number' &&
    typeof firstViewport?.maxContentWidthRatio === 'number' &&
    typeof firstViewport?.interactiveCount === 'number' &&
    typeof telemetry?.documentHeightPx === 'number' &&
    typeof fit?.overflowPx === 'number' &&
    typeof fit?.collisions === 'number' &&
    typeof fit?.crushed === 'number'
  )
}

const isIframePreviewLifecycleMessage = (
  value: unknown,
): value is IframePreviewLifecycleMessage => {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.bridgeId === 'string' &&
    (record.type === 'ship-fast-preview-mounted' ||
      record.type === 'ship-fast-preview-failed')
  )
}

const isIframePreviewEditContextMessage = (
  value: unknown,
): value is IframePreviewEditContextMessage => {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (
    record.type !== 'ship-fast-preview-edit-context' ||
    typeof record.bridgeId !== 'string' ||
    record.context === null ||
    typeof record.context !== 'object'
  ) {
    return false
  }
  const context = record.context as Record<string, unknown>
  if (
    typeof context.activeRoute !== 'string' ||
    typeof context.viewportHtml !== 'string' ||
    context.viewport === null ||
    typeof context.viewport !== 'object'
  ) {
    return false
  }
  const viewport = context.viewport as Record<string, unknown>
  return (
    typeof viewport.width === 'number' && typeof viewport.height === 'number'
  )
}

const IFRAME_INLINE_EDIT_RUNTIME = `(function () {
  var bridgeId = "__SHIP_FAST_INLINE_EDIT_BRIDGE_ID__";
  var active = false;
  var committedRoute = '';
  var requestedRoute = '';
  var activeTextEdit = null;
  var hoverOverlay = document.createElement('div');
  var selectedOverlay = document.createElement('div');
  var baseStyle = 'position:fixed!important;display:none;pointer-events:none;box-sizing:border-box;z-index:2147483646;transition:none!important;animation:none!important;transform:none!important;';
  hoverOverlay.setAttribute('data-ship-fast-iframe-inspector', 'hover');
  selectedOverlay.setAttribute('data-ship-fast-iframe-inspector', 'selected');
  hoverOverlay.style.cssText = baseStyle + 'border:1px solid #3b82f6;background:rgba(59,130,246,.18);';
  selectedOverlay.style.cssText = baseStyle + 'border:1px solid rgba(103,232,249,.95);background:rgba(2,8,23,.08);box-shadow:0 0 0 1px rgba(8,47,73,.9),0 0 0 4px rgba(34,211,238,.1);border-radius:2px;';

  function mountOverlays() {
    if (!document.body) return;
    if (!hoverOverlay.isConnected) document.body.appendChild(hoverOverlay);
    if (!selectedOverlay.isConnected) document.body.appendChild(selectedOverlay);
  }

  function position(overlay, rect) {
    overlay.style.left = rect.left + 'px';
    overlay.style.top = rect.top + 'px';
    overlay.style.width = rect.width + 'px';
    overlay.style.height = rect.height + 'px';
    overlay.style.display = 'block';
  }

  function clear() {
    hoverOverlay.style.display = 'none';
    selectedOverlay.style.display = 'none';
  }

  function cleanOuterHTML(element) {
    var clone = element.cloneNode(true);
    clone.removeAttribute('contenteditable');
    clone.removeAttribute('data-ship-fast-inline-editing');
    return clone.outerHTML;
  }

  function cleanViewportHTML() {
    if (!document.body) return '';
    var clone = document.body.cloneNode(true);
    var transient = clone.querySelectorAll(
      'script,style,[data-ship-fast-iframe-inspector],[data-ship-fast-inline-edit-runtime],[data-ship-fast-edit-transition]'
    );
    for (var i = 0; i < transient.length; i++) transient[i].remove();
    var edited = clone.querySelectorAll('[contenteditable],[data-ship-fast-inline-editing],.sf-translation-shimmer');
    for (var j = 0; j < edited.length; j++) {
      edited[j].removeAttribute('contenteditable');
      edited[j].removeAttribute('data-ship-fast-inline-editing');
      edited[j].classList.remove('sf-translation-shimmer');
      edited[j].classList.remove('text-muted-foreground');
      if (edited[j].hasAttribute('class') && !edited[j].getAttribute('class').trim()) {
        edited[j].removeAttribute('class');
      }
    }
    return clone.innerHTML.slice(0, 30000);
  }

  function activeRoute() {
    if (committedRoute) return committedRoute;
    var hash = window.location.hash.replace(/^#\\/?/, '').trim();
    if (!hash) return '/';
    try { return decodeURIComponent(hash); } catch (_) { return hash; }
  }

  function emitEditContext() {
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-preview-edit-context',
      context: {
        activeRoute: activeRoute(),
        viewportHtml: cleanViewportHTML(),
        viewport: { width: window.innerWidth, height: window.innerHeight }
      }
    }, '*');
  }

  function emitPreviewMounted() {
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-preview-mounted',
      activeRoute: activeRoute()
    }, '*');
  }

  function emitPreviewTelemetry() {
    var viewportArea = Math.max(1, window.innerWidth * window.innerHeight);
    var main = document.querySelector('main');
    var mainRect = main ? main.getBoundingClientRect() : null;
    var visible = Array.prototype.filter.call(document.querySelectorAll('main, header, section, article, form, nav, table, [role="main"]'), function (element) {
      var rect = element.getBoundingClientRect();
      var style = window.getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });
    var maxWidth = visible.reduce(function (largest, element) { return Math.max(largest, element.getBoundingClientRect().width); }, 0);
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-preview-layout-telemetry',
      telemetry: {
        activeRoute: activeRoute(),
        viewport: { width: window.innerWidth, height: window.innerHeight },
        firstViewport: {
          mainTopPx: mainRect ? Math.max(0, mainRect.top) : null,
          mainAreaRatio: mainRect ? Math.min(1, (Math.min(mainRect.bottom, window.innerHeight) - Math.max(mainRect.top, 0)) * Math.min(mainRect.width, window.innerWidth) / viewportArea) : 0,
          maxContentWidthRatio: Math.min(1, maxWidth / Math.max(1, window.innerWidth)),
          interactiveCount: document.querySelectorAll('button, input, select, textarea, a[href]').length
        },
        documentHeightPx: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
        fit: measureViewportFit()
      }
    }, '*');
  }

  // Does the page survive this width? maxContentWidthRatio above is clamped to
  // 1 and structurally cannot say. These are the unclamped facts.
  function measureViewportFit(){
    var docEl = document.documentElement;
    var vw = docEl.clientWidth;
    var overflowPx = Math.max(0, docEl.scrollWidth - vw);
    var boxes = [];
    var crushed = 0;
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function (element) {
      var own = '';
      for (var i = 0; i < element.childNodes.length; i++) {
        var node = element.childNodes[i];
        if (node.nodeType === 3) own += ' ' + node.textContent;
      }
      own = own.trim();
      if (own.length < 2) return;
      var rect = element.getBoundingClientRect();
      if (rect.width < 3 || rect.height < 3) return;
      boxes.push({ element: element, rect: rect });
      if (own.length < 12) return;
      var lineHeight = parseFloat(window.getComputedStyle(element).lineHeight) || 16;
      var lines = Math.round(rect.height / lineHeight);
      if (rect.width < 130 && lines >= 3 && lines > own.split(/\s+/).length / 2) crushed++;
    });
    // Overlapping text that is not nested — how a desktop layout reads on a
    // phone without ever widening the page.
    var collisions = 0;
    for (var a = 0; a < boxes.length; a++) {
      for (var b = a + 1; b < boxes.length; b++) {
        var one = boxes[a], two = boxes[b];
        if (one.element.contains(two.element) || two.element.contains(one.element)) continue;
        var overlapX = Math.min(one.rect.right, two.rect.right) - Math.max(one.rect.left, two.rect.left);
        var overlapY = Math.min(one.rect.bottom, two.rect.bottom) - Math.max(one.rect.top, two.rect.top);
        if (overlapX > 2 && overlapY > 2) collisions++;
      }
    }
    return { overflowPx: overflowPx, collisions: collisions, crushed: crushed };
  }

  function emitPreviewFailed(message) {
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-preview-failed',
      error: message || 'HTML preview failed'
    }, '*');
  }

  function emitCommittedPreview() {
    if (requestedRoute && activeRoute() !== requestedRoute) return;
    emitEditContext();
    emitPreviewTelemetry();
    emitPreviewMounted();
  }

  window.addEventListener('ship-fast-route-state', function (event) {
    var route = event.detail && typeof event.detail.route === 'string'
      ? event.detail.route.trim()
      : '';
    if (!route) return;
    committedRoute = route;
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(emitCommittedPreview);
    });
  });

  window.addEventListener('load', function () {
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        emitCommittedPreview();
      });
    });
  });

  function textOccurrenceIndex(element, text) {
    var normalized = normalizeText(text);
    var peers = Array.prototype.filter.call(
      document.querySelectorAll(element.tagName.toLowerCase()),
      function (candidate) { return normalizeText(candidate.textContent) === normalized; }
    );
    var index = peers.indexOf(element);
    return index < 0 ? 0 : index;
  }

  function finishTextEdit(commit) {
    if (!activeTextEdit) return;
    var edit = activeTextEdit;
    activeTextEdit = null;
    edit.element.removeAttribute('contenteditable');
    edit.element.removeAttribute('data-ship-fast-inline-editing');
    if (!commit) {
      edit.element.textContent = edit.originalText;
      return;
    }
    var nextText = edit.element.textContent || '';
    if (nextText === edit.originalText) return;
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-inline-edit-text-change',
      element: { outerHTML: cleanOuterHTML(edit.element) },
      oldText: edit.originalText,
      newText: nextText,
      occurrenceIndex: edit.occurrenceIndex
    }, '*');
  }

  function canEditText(element) {
    var blocked = /^(input|textarea|select|option|svg|path|img|video|audio|canvas|iframe)$/i;
    if (blocked.test(element.tagName)) return false;
    if (!normalizeText(element.textContent)) return false;
    return !element.querySelector('div,p,section,article,header,footer,nav,main,aside,table,form,h1,h2,h3,h4,h5,h6,li');
  }

  function beginTextEdit(element) {
    if (!canEditText(element)) return;
    if (activeTextEdit && activeTextEdit.element !== element) finishTextEdit(true);
    if (activeTextEdit && activeTextEdit.element === element) return;
    var originalText = element.textContent || '';
    activeTextEdit = {
      element: element,
      originalText: originalText,
      occurrenceIndex: textOccurrenceIndex(element, originalText)
    };
    element.setAttribute('contenteditable', 'true');
    element.setAttribute('data-ship-fast-inline-editing', 'true');
    element.focus({ preventScroll: true });
    var range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    var selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }

  function elementIndex(element) {
    if (!element.parentElement) return 1;
    var peers = Array.prototype.filter.call(
      element.parentElement.children,
      function (child) { return child.tagName === element.tagName; }
    );
    return peers.indexOf(element) + 1;
  }

  function elementPath(element) {
    var parts = [];
    var current = element;
    while (current && current !== document.body) {
      var tag = current.tagName.toLowerCase();
      var id = current.id ? '#' + CSS.escape(current.id) : '';
      parts.unshift(tag + id + (id ? '' : ':nth-of-type(' + elementIndex(current) + ')'));
      current = current.parentElement;
    }
    return parts.join(' > ') || element.tagName.toLowerCase();
  }

  function normalizeText(value) {
    return (value || '').trim().replace(/\\s+/g, ' ');
  }

  function nearestAttribute(element, name) {
    var owner = element.closest('[' + name + ']');
    return owner ? owner.getAttribute(name) || undefined : undefined;
  }

  function sectionAnchor(element) {
    var current = element;
    while (current && current !== document.body) {
      if (current.id) return '#' + current.id;
      var classes = current.getAttribute('class');
      if (classes) return classes;
      var page = current.getAttribute('data-sf-export-page');
      if (page) return '[data-sf-export-page="' + page.replace(/"/g, '\\"') + '"]';
      current = current.parentElement;
    }
    return undefined;
  }

  function selectElement(target) {
    mountOverlays();
    var rect = target.getBoundingClientRect();
    position(selectedOverlay, rect);
    hoverOverlay.style.display = 'none';
    var componentOwner = target.closest('[data-element-component]');
    var selection = {
      tag: target.tagName.toLowerCase(),
      elementPath: elementPath(target),
      textContent: normalizeText(target.textContent),
      outerHTML: cleanOuterHTML(target),
      boundingBox: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
    };
    var pageLabel = nearestAttribute(target, 'data-sf-export-page');
    var anchor = sectionAnchor(target);
    if (pageLabel) selection.pageLabel = pageLabel;
    if (anchor) selection.sectionAnchor = anchor;
    if (componentOwner) {
      selection.elementComponent = componentOwner.getAttribute('data-element-component') || undefined;
      selection.elementVar = componentOwner.getAttribute('data-element-var') || undefined;
    }
    window.parent.postMessage({
      bridgeId: bridgeId,
      type: 'ship-fast-inline-edit-selection',
      element: {
        outerHTML: cleanOuterHTML(target),
        textEditable: !!activeTextEdit && activeTextEdit.element === target
      },
      selection: selection
    }, '*');
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.bridgeId !== bridgeId || data.type !== 'ship-fast-inline-edit-mode') return;
    active = data.active === true;
    document.documentElement.style.cursor = active ? 'crosshair' : '';
    if (!active) {
      finishTextEdit(false);
      clear();
    }
  });

  // Scroll keeper. The parent cannot read this sandboxed (opaque-origin)
  // document, so scroll offset crosses the postMessage bridge: reported here,
  // restored here (clamped to THIS document's height) into the next version.
  //
  // What gets reported is the user's INTENDED offset, not whatever scrollY
  // happens to be: while an edit re-renders a section the document can
  // shrink for a moment and the browser clamps scrollY (1487 -> 664), which
  // is not the user moving. A scroll that lands at the bottom of the current
  // document, above the intended offset, with no user input just before it,
  // is a clamp and is ignored.
  var scrollQueued = false;
  var intendedX = 0;
  var intendedY = 0;
  var lastInputAt = 0;
  var restoreToken = 0;
  ['wheel', 'touchstart', 'touchmove', 'keydown', 'pointerdown', 'mousedown'].forEach(function (name) {
    window.addEventListener(name, function () { lastInputAt = Date.now(); }, { passive: true, capture: true });
  });
  function docHeight() {
    var doc = document.documentElement;
    var body = document.body;
    return Math.max(doc.scrollHeight, body ? body.scrollHeight : 0);
  }
  function scrollMax() {
    var doc = document.documentElement;
    var body = document.body;
    return {
      x: Math.max(0, Math.max(doc.scrollWidth, body ? body.scrollWidth : 0) - window.innerWidth),
      y: Math.max(0, docHeight() - window.innerHeight)
    };
  }
  function trackScroll() {
    var x = window.scrollX || 0;
    var y = window.scrollY || 0;
    var clamped = y < intendedY
      && y >= scrollMax().y - 1
      && Date.now() - lastInputAt > 1500;
    if (clamped) return;
    intendedX = x;
    intendedY = y;
  }
  function emitScroll(requestId) {
    scrollQueued = false;
    trackScroll();
    var message = {
      bridgeId: bridgeId,
      type: 'ship-fast-preview-scroll',
      x: intendedX,
      y: intendedY
    };
    if (typeof requestId === 'string') message.requestId = requestId;
    window.parent.postMessage(message, '*');
  }
  window.addEventListener('scroll', function () {
    trackScroll();
    if (scrollQueued) return;
    scrollQueued = true;
    window.requestAnimationFrame(function () { emitScroll(); });
  }, { passive: true });
  function applyScroll(x, y) {
    var max = scrollMax();
    var left = Math.min(Math.max(0, x), max.x);
    var top = Math.min(Math.max(0, y), max.y);
    if ((window.scrollX || 0) === left && (window.scrollY || 0) === top) return;
    window.scrollTo({ left: left, top: top, behavior: 'instant' });
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.bridgeId !== bridgeId) return;
    // Live read, independent of scroll-event timing: the parent asks right
    // before it swaps frames.
    if (data.type === 'ship-fast-preview-get-scroll') {
      emitScroll(typeof data.requestId === 'string' ? data.requestId : undefined);
      return;
    }
    if (data.type !== 'ship-fast-preview-restore-scroll') return;
    var x = typeof data.x === 'number' ? data.x : 0;
    var y = typeof data.y === 'number' ? data.y : 0;
    var token = ++restoreToken;
    var startedAt = Date.now();
    var lastHeight = -1;
    var stableFrames = 0;
    var acked = false;
    intendedX = x;
    intendedY = y;
    function ack() {
      if (acked) return;
      acked = true;
      window.parent.postMessage({
        bridgeId: bridgeId,
        type: 'ship-fast-preview-scroll-restored',
        x: window.scrollX || 0,
        y: window.scrollY || 0
      }, '*');
    }
    // The new document is often still growing (CDN styles, fonts, images), so
    // its max scroll is lower now than it will be. Keep re-applying the
    // target until reached, the height settles, the user takes over, or 4s.
    function step() {
      if (token !== restoreToken) return;
      if (lastInputAt > startedAt) { ack(); return; }
      applyScroll(x, y);
      var reached = Math.abs((window.scrollY || 0) - y) <= 1;
      var height = docHeight();
      stableFrames = height === lastHeight ? stableFrames + 1 : 0;
      lastHeight = height;
      var elapsed = Date.now() - startedAt;
      if (reached) { ack(); return; }
      if (stableFrames >= 20 || elapsed >= 1500) ack();
      if (elapsed < 4000) window.requestAnimationFrame(step);
    }
    applyScroll(x, y);
    window.requestAnimationFrame(step);
  });

  window.addEventListener('hashchange', emitEditContext);
  window.addEventListener('popstate', emitEditContext);
  window.addEventListener('resize', emitEditContext);
  // The device toggle changes the wrapper width without reloading srcDoc, so
  // 'load' alone never re-measures. Debounced: the fit scan is O(n^2) over
  // text boxes and must not run on every resize frame.
  var fitTimer = null;
  window.addEventListener('resize', function(){
    if (fitTimer) clearTimeout(fitTimer);
    fitTimer = setTimeout(emitPreviewTelemetry, 250);
  });
  document.addEventListener('click', function () {
    window.setTimeout(emitEditContext, 0);
  }, true);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', emitEditContext, { once: true });
  } else {
    window.requestAnimationFrame(emitEditContext);
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.bridgeId !== bridgeId) return;
    if (data.type === 'ship-fast-preview-navigate' && typeof data.route === 'string') {
      var route = data.route.replace(/^#\\/?/, '').replace(/^\\//, '').trim();
      if (route) {
        requestedRoute = route;
        try {
          history.replaceState({ page: route }, '', '#/' + route);
        } catch {
          // Sandboxed srcdoc previews have an opaque origin and cannot mutate history.
        }
        window.dispatchEvent(new CustomEvent('sf-navigate', { detail: { page: route } }));
      }
    }
    if (data.type === 'ship-fast-inline-edit-commit') finishTextEdit(true);
    if (data.type === 'ship-fast-inline-edit-cancel') finishTextEdit(false);
    if (data.type === 'ship-fast-inline-edit-image-preview') {
      var image = document.querySelector(data.elementPath);
      if (image instanceof HTMLImageElement && typeof data.src === 'string') {
        image.src = data.src;
      }
    }
  });

  document.addEventListener('mousemove', function (event) {
    if (!active) return;
    var target = event.target;
    if (!(target instanceof HTMLElement) || target.hasAttribute('data-ship-fast-iframe-inspector')) return;
    mountOverlays();
    position(hoverOverlay, target.getBoundingClientRect());
  }, true);

  document.addEventListener('click', function (event) {
    if (!active) return;
    var target = event.target;
    if (!(target instanceof HTMLElement) || target.hasAttribute('data-ship-fast-iframe-inspector')) return;
    event.preventDefault();
    event.stopPropagation();
    beginTextEdit(target);
    selectElement(target);
  }, true);

  document.addEventListener('keydown', function (event) {
    if (!activeTextEdit) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      finishTextEdit(true);
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      finishTextEdit(false);
    }
  }, true);
})();`

// Intro chip flyouts get their own script so nothing that throws inside the
// inline-edit runtime can stop the loader's measure/hide/restore bridge.
const IFRAME_FLYOUT_RUNTIME = `(function () {
  var bridgeId = "__SHIP_FAST_INLINE_EDIT_BRIDGE_ID__";
  // Intro chip flyouts: the loader overlay lives in the parent window and
  // cannot touch this sandboxed document, so it asks over postMessage where
  // the committed photo (an <img>, or a CSS background) for each floating chip
  // currently sits, and asks us to
  // hide/reveal it around the clone flight. Only the embedder may ask.
  function flyoutPathOf(src) {
    try { return new URL(src, window.location.href).pathname; } catch (_) { return src; }
  }
  // The same asset can appear several times (hero + card + footer) — the
  // largest rendered instance is the one the eye calls "the picture".
  function findFlyoutImg(path) {
    var best = null;
    var bestArea = 0;
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var candidate = imgs[i];
      var src = candidate.currentSrc || candidate.src;
      if (!src || flyoutPathOf(src) !== path) continue;
      // A lazy image below the fold would never finish loading in time.
      if (candidate.loading === 'lazy') candidate.loading = 'eager';
      var rect = candidate.getBoundingClientRect();
      if (!best || rect.width * rect.height > bestArea) {
        best = candidate;
        bestArea = rect.width * rect.height;
      }
    }
    return best;
  }
  // Generated sites often paint photos as CSS backgrounds (hero sections,
  // cards). Scanning computed styles is costly, so each path is rescanned at
  // most every 400ms and a hit is cached while it stays connected.
  var bgCache = {};
  var bgScannedAt = {};
  function findFlyoutBackground(path) {
    var cached = bgCache[path];
    if (cached && cached.isConnected) return cached;
    var now = Date.now();
    if (bgScannedAt[path] && now - bgScannedAt[path] < 400) return null;
    bgScannedAt[path] = now;
    var best = null;
    var bestArea = 0;
    var all = document.body ? document.body.getElementsByTagName('*') : [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var bg = window.getComputedStyle(el).backgroundImage;
      if (!bg || bg === 'none' || bg.indexOf(path) === -1) continue;
      var rect = el.getBoundingClientRect();
      if (!best || rect.width * rect.height > bestArea) {
        best = el;
        bestArea = rect.width * rect.height;
      }
    }
    bgCache[path] = best;
    return best;
  }
  function findFlyoutTarget(path) {
    var img = findFlyoutImg(path);
    if (img) return { el: img, kind: 'img' };
    var bgEl = findFlyoutBackground(path);
    return bgEl ? { el: bgEl, kind: 'bg' } : null;
  }
  // Exactly the elements hidden for a path, so restore never misses one even
  // if a different instance became the largest in the meantime.
  var hidden = {};
  function hideTarget(path, target) {
    if (target.kind === 'img') target.el.style.visibility = 'hidden';
    else target.el.style.setProperty('background-image', 'none', 'important');
    (hidden[path] = hidden[path] || []).push(target);
  }
  function restorePath(path) {
    var list = hidden[path] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === 'img') list[i].el.style.visibility = '';
      else list[i].el.style.removeProperty('background-image');
    }
    delete hidden[path];
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || event.source !== window.parent) return;
    if (data.type === 'ship-fast-flyout-measure' && Array.isArray(data.paths)) {
      var results = [];
      for (var i = 0; i < data.paths.length; i++) {
        var path = String(data.paths[i]);
        var target = findFlyoutTarget(path);
        if (!target) {
          results.push({ path: path, found: false, ready: false, rect: null, radius: null });
          continue;
        }
        if (data.hide === true) hideTarget(path, target);
        var rect = target.el.getBoundingClientRect();
        var radius = parseFloat(window.getComputedStyle(target.el).borderRadius);
        var loaded = target.kind === 'bg' || target.el.complete;
        results.push({
          path: path,
          found: true,
          ready: loaded && rect.width >= 2 && rect.height >= 2,
          rect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height },
          radius: isFinite(radius) ? radius : null
        });
      }
      window.parent.postMessage({
        bridgeId: bridgeId,
        type: 'ship-fast-flyout-rects',
        req: data.req,
        results: results
      }, '*');
    }
    if (data.type === 'ship-fast-flyout-restore' && Array.isArray(data.paths)) {
      for (var j = 0; j < data.paths.length; j++) restorePath(String(data.paths[j]));
    }
  });
})();`

const escapeHtmlAttribute = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

export const injectIframeInlineEditRuntime = (
  html: string,
  bridgeId: string,
  nonce?: string,
) => {
  const nonceAttribute = nonce ? ` nonce="${escapeHtmlAttribute(nonce)}"` : ''
  const bridgeRuntime = IFRAME_INLINE_EDIT_RUNTIME.replace(
    '"__SHIP_FAST_INLINE_EDIT_BRIDGE_ID__"',
    JSON.stringify(bridgeId),
  )
  const flyoutRuntime = IFRAME_FLYOUT_RUNTIME.replace(
    '"__SHIP_FAST_INLINE_EDIT_BRIDGE_ID__"',
    JSON.stringify(bridgeId),
  )
  const runtime = `<script${nonceAttribute} data-ship-fast-flyout-runtime>${flyoutRuntime}</script><script${nonceAttribute} data-ship-fast-inline-edit-runtime>${bridgeRuntime}</script>`
  return /<\/body\s*>/i.test(html)
    ? html.replace(/<\/body\s*>/i, `${runtime}</body>`)
    : `${html}${runtime}`
}

/**
 * Build the fully-transformed standalone preview document. The html is
 * served back through /api/preview-doc (see usePreviewDocumentUrl) so the
 * iframe loads a real HTTP document — sandboxed data:/blob: iframe documents
 * render blank on Chromium 153+. The route's response CSP `sandbox`
 * directive re-establishes the opaque origin the data: URL used to imply,
 * and because the served document carries no inherited CSP the model's
 * inline handlers, eval, and template-literal-generated HTML still run
 * unmodified. Seed isolated storage before model scripts run; the
 * authenticated message bridge persists only this generated site's
 * namespaced storage entries.
 */
export const buildPreviewDocumentHtml = (
  html: string,
  bridgeId: string,
  storage: GeneratedStorageRuntimeOptions,
  reportHealth = false,
  recorder: PreviewRecorder | null = null,
  /**
   * Adds the page's server-compiled Tailwind CSS (`/api/site-doc` only, see
   * `injectPrecompiledTailwind`; the browser cannot compile it). With it the
   * page paints styled at once and the paint gate is skipped.
   */
  injectTailwindCss: ((html: string) => string) | null = null,
): string => {
  // The doc is served under /api/preview-doc/<id> — rewrite the self-hosted
  // Tailwind path to the absolute CDN URL so it cannot resolve against the
  // route's own path.
  const withCdnTailwind = html.replaceAll(
    SELF_HOSTED_TAILWIND_PATH,
    'https://cdn.tailwindcss.com',
  )
  const withColors = repairDeclaredColorUtilities(withCdnTailwind).html
  const withVideos = injectGeneratedVideoRuntime(withColors)
  const withIcons = deferGeneratedLucideInitialization(withVideos).html
  const withHandlers = compileStaticInlineHandlers(withIcons).html
  const withStorage = injectGeneratedStorageRuntime(withHandlers, storage)
  const withFeatures = injectHtmlFeatureRuntime(withStorage, undefined)
  const withInlineEdit = injectIframeInlineEditRuntime(
    withFeatures,
    bridgeId,
    undefined,
  )
  const withTailwind = injectTailwindCss
    ? injectTailwindCss(withInlineEdit)
    : withInlineEdit
  const document = gateTailwindFirstPaint(preloadExternalScripts(withTailwind))
  const recorded = recorder
    ? injectPreviewRecorder(document, recorder)
    : document
  // Injected last so it lands first in <head> and sees everything after it.
  return reportHealth ? injectPreviewHealthRuntime(recorded) : recorded
}

/** `buildPreviewDocumentHtml` over a `PreviewDocumentInput`. */
export const buildPreviewDocument = (
  input: PreviewDocumentInput,
  injectTailwindCss: ((html: string) => string) | null = null,
): string =>
  buildPreviewDocumentHtml(
    input.previewSource,
    input.bridgeId,
    input.storage,
    input.reportHealth === true,
    input.recorder ?? null,
    injectTailwindCss,
  )

/**
 * The model source as the preview frame renders it: the selected logo baked
 * in, Tailwind pointed at the CDN. Shared with the SSR loader so both sides
 * derive the same `PreviewDocumentInput`.
 */
export const toPreviewSource = (
  source: string,
  logoSrc: string | null,
): string =>
  rewriteTailwindCdn(logoSrc ? replaceLogoInSource(source, logoSrc) : source)

const isIframeInlineEditSelectionMessage = (
  value: unknown,
): value is IframeInlineEditSelectionMessage => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<IframeInlineEditSelectionMessage>
  return (
    candidate.type === 'ship-fast-inline-edit-selection' &&
    typeof candidate.bridgeId === 'string' &&
    typeof candidate.element?.outerHTML === 'string' &&
    !!candidate.selection &&
    typeof candidate.selection.tag === 'string' &&
    typeof candidate.selection.elementPath === 'string'
  )
}

const isIframeInlineEditTextChangeMessage = (
  value: unknown,
): value is IframeInlineEditTextChangeMessage => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<IframeInlineEditTextChangeMessage>
  return (
    candidate.type === 'ship-fast-inline-edit-text-change' &&
    typeof candidate.bridgeId === 'string' &&
    typeof candidate.element?.outerHTML === 'string' &&
    typeof candidate.oldText === 'string' &&
    typeof candidate.newText === 'string' &&
    typeof candidate.occurrenceIndex === 'number'
  )
}

const createElementProxy = (outerHTML: string): HTMLElement | null => {
  const template = document.createElement('template')
  template.innerHTML = outerHTML.trim()
  const element = template.content.firstElementChild
  return element instanceof HTMLElement ? element : null
}

export const isStandaloneHtmlDocument = (source: string): boolean =>
  /^\s*<!doctype\s+html\b/i.test(source) || /<html\b[^>]*>/i.test(source)

/** Navigation guard script — intercepts all <a> clicks in standalone HTML
 *  documents, prevents default navigation (which would break the sandboxed
 *  iframe), and sends a postMessage to the parent window with the target href.
 *  Hash links (#section) are handled internally with smooth scroll. The parent
 *  dashboard listens for 'ship-fast-nav' and generates the subpage on demand.
 *  Shared by injectNavigationGuard and injectHtmlFeatureRuntime so the
 *  standalone-HTML preview path keeps multi-page navigation working. */
const NAVIGATION_GUARD_SCRIPT = `<script>(function(){
  function navigate(href, target){
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'ship-fast-nav', href: href, target: target }, '*');
    } else {
      // Standalone (deployed/exported) — show the target page section if it exists
      var slug = href.replace(/^\\/+/, '').split('/')[0];
      var el = document.querySelector('[data-page="' + slug + '"]') || document.getElementById(slug);
      if (el) {
        document.querySelectorAll('[data-page]').forEach(function(p){ p.classList.add('hidden'); });
        el.classList.remove('hidden');
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }
  document.addEventListener('click', function(e) {
    var a = e.target.closest('a');
    if (a) {
      var href = a.getAttribute('href');
      if (!href || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      if (href.startsWith('#')) {
        e.preventDefault();
        var id = href.slice(1);
        var el = id ? document.getElementById(id) : null;
        if (!el && id) {
          try { el = document.getElementById(decodeURIComponent(id)); } catch (_) {}
        }
        if (el) el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
      e.preventDefault();
      navigate(href, a.getAttribute('target'));
      return;
    }
    // Buttons carrying data-nav="<slug>" — the model often builds nav as
    // <button> (not <a>); without this branch every button-nav is dead.
    // The repairInteractiveCompleteness shim (baked into the artifact) also
    // handles data-nav for the deploy/export path; here we re-handle it for
    // the preview sandbox so the postMessage reaches the dashboard. Both
    // listeners are capture-phase on document; the first preventDefault wins
    // and the second's navigate() is a harmless no-op (parent already notified).
    var navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      e.preventDefault();
      var slug = navBtn.getAttribute('data-nav');
      if (slug) navigate(slug, navBtn.getAttribute('data-nav-target'));
    }
  }, true);
})();</script>`

/** Injects a navigation guard script into standalone HTML documents.
 *  Intercepts all <a> clicks, prevents default navigation (which would break
 *  the sandboxed iframe), and sends a postMessage to the parent window with
 *  the target href. Hash links (#section) are handled internally with smooth
 *  scroll. The parent can use the postMessage to trigger subpage generation.
 */
export function injectNavigationGuard(html: string, cspNonce?: string): string {
  const runtime = applyNonceToScripts(NAVIGATION_GUARD_SCRIPT, cspNonce)
  // Inject before </body> (or at end if no </body>)
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, runtime + '</body>')
  }
  return html + runtime
}

/** Injects the full feature runtime into standalone HTML documents.
 *  Includes: navigation guard, theme listener, logo swap listener,
 *  broken-image cleanup, and translation runtime.
 *  This is the HTML-native equivalent of what buildHtmlAppHtml injects
 *  — all listeners are DOM-based and framework-agnostic. */
const injectPreviewScrollbarStyle = (
  html: string,
  cspNonce?: string,
): string => {
  const nonce = cspNonce ? ` nonce="${escapeHtmlAttribute(cspNonce)}"` : ''
  const style = `<style${nonce} data-ship-fast-preview-scrollbar>
html, body { scrollbar-color: transparent transparent; scrollbar-width: none; }
html::-webkit-scrollbar, body::-webkit-scrollbar { width: 0; height: 0; background: transparent; }
html::-webkit-scrollbar-thumb, body::-webkit-scrollbar-track { background: transparent; }
</style>`
  return /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, style + '</head>')
    : style + html
}

/**
 * Narrow-viewport survival layer for generated sites.
 *
 * This used to be injected only when the dashboard's device toggle was set to
 * `mobile`, which meant the one mobile view anybody ever looked at was the
 * only one that got it: `SessionPreviewPage` hardcodes `deviceMode="desktop"`,
 * and that component is the surface behind /deployed/$slug *and* the
 * *.ship-fast.ai subdomain rewrite. The team saw stacked columns and a
 * hamburger; a real phone got the raw generated HTML. Sites shipped broken
 * precisely because the preview said they were fine.
 *
 * It is now always injected and gated on the *actual* viewport, so preview and
 * reality are the same thing at every width, and rotating a phone is handled.
 * The CSS lives inside the media query; the synthesized nav controls are
 * display:none outside it, because the script that creates them runs only
 * below the breakpoint but its nodes persist if the window is widened again.
 *
 * This is a floor, not the answer. Whether generated sites still need it is
 * the question the layout telemetry is being wired up to settle.
 */
export function injectHtmlFeatureRuntime(
  html: string,
  cspNonce?: string,
): string {
  // NAVIGATION_GUARD_SCRIPT intercepts <a> clicks and posts 'ship-fast-nav' to
  // the parent so the dashboard can generate the target subpage on demand.
  // The narrow-viewport layer is always present and gates itself on the real
  // viewport — the device toggle must not decide what a phone receives.
  const featureRuntime = NAVIGATION_GUARD_SCRIPT + THEME_LISTENER_SCRIPT

  const runtime = applyNonceToScripts(featureRuntime, cspNonce)
  // Sessions generated before the layer was persisted still need it at render;
  // the injector no-ops when the artifact already carries it.
  const styledHtml = injectScrollBehaviorGuard(
    injectPreviewScrollbarStyle(injectNarrowViewportRuntime(html), cspNonce),
    cspNonce,
  )
  // Inject before </body> (or at end if no </body>)
  if (/<\/body>/i.test(styledHtml)) {
    return styledHtml.replace(/<\/body>/i, runtime + '</body>')
  }
  return styledHtml + runtime
}

/** Stamps a CSP nonce onto every `<script` tag in a fragment so inline scripts
 *  injected into a srcdoc iframe satisfy the parent page's nonce-based CSP
 *  (srcdoc iframes inherit the embedding document's policy). No-op without a
 *  nonce — keeps non-dashboard callers (exports, gallery) unchanged. */
const applyNonceToScripts = (fragment: string, cspNonce?: string): string => {
  if (!cspNonce) return fragment
  const nonceAttribute = ` nonce="${escapeHtmlAttribute(cspNonce)}"`
  return fragment.replace(/<script(?=[\s>])/g, `<script${nonceAttribute}`)
}

export function GeneratedModulePreview({
  source,
  sourceUrl = null,
  sessionId,
  anonymousOwnerSecret: providedAnonymousOwnerSecret,
  preferredLanguage = 'en',
  isDark = true,
  themeStyles = null,
  deviceMode = 'desktop',
  previewToolMode = null,
  onPreviewSelect,
  editMode = false,
  onTextChange,
  onElementActivate,
  onCommitText,
  onSectionSelect,
  onPreviewReady,
  onPreviewFailed,
  onPreviewTelemetry,
  onEditContextChange,
  onPreviewScroll,
  preferredRoute,
  selectedBrandLogo = null,
  mediaRevision,
  bridgeId,
  serverDocumentUrl = null,
  reportHealth = false,
}: GeneratedModulePreviewProps) {
  const { getToken } = useOptionalAuth()
  const anonymousOwnerSecret =
    providedAnonymousOwnerSecret ??
    (typeof window === 'undefined' || !sessionId
      ? undefined
      : readAnonymousOwnerSecret(window.localStorage, sessionId))

  const [localizedSource, setLocalizedSource] = useState(source)
  const [isLocalizing, setIsLocalizing] = useState(false)
  useEffect(() => {
    const locale = preferredLanguage.trim().toLowerCase()
    if (!locale || locale === 'en' || locale.startsWith('en-')) {
      setLocalizedSource(source)
      setIsLocalizing(false)
      return
    }

    const isHtml = isStandaloneHtmlDocument(source)
    const texts = isHtml
      ? extractHtmlSourceStrings(source)
      : extractGeneratedSourceStrings(source)
    if (texts.length === 0) {
      setLocalizedSource(source)
      setIsLocalizing(false)
      return
    }

    let cancelled = false
    let transitionTimer: number | undefined
    setLocalizedSource(source)
    setIsLocalizing(true)
    const finishLocalization = () => {
      transitionTimer = window.setTimeout(() => {
        if (!cancelled) setIsLocalizing(false)
      }, 180)
    }
    void translatePreviewBatch(texts, locale, {
      sessionId,
      anonymousOwnerSecret,
      getAuthToken: () => getToken({ template: 'convex' }),
    })
      .then((translations) => {
        if (cancelled) return
        const entries = texts.map((sourceText, index) => ({
          sourceText,
          translation: translations[index] ?? sourceText,
        }))
        setLocalizedSource(
          isHtml
            ? applyCachedTranslationsToHtmlSource(source, entries, locale)
            : applyCachedTranslationsToSource(source, entries),
        )
        finishLocalization()
      })
      .catch(() => {
        if (!cancelled) setLocalizedSource(source)
        finishLocalization()
      })

    return () => {
      cancelled = true
      if (transitionTimer !== undefined) {
        window.clearTimeout(transitionTimer)
      }
    }
  }, [anonymousOwnerSecret, getToken, preferredLanguage, sessionId, source])

  const selectedLogoSrc =
    selectedBrandLogo?.logo || selectedBrandLogo?.icon || null
  // Bake the selected logo into the iframe document as well as forwarding the
  // live message. This makes selection visibly update even on existing pages
  // that were generated before logo slots were part of the output contract.
  const previewSource = toPreviewSource(localizedSource, selectedLogoSrc)
  const isStandaloneHtml = isStandaloneHtmlDocument(previewSource)
  // Features (logo, theme, translation, inline edit, navigation) are now
  // active for HTML iframes. The runtimes are DOM-based and framework-agnostic.
  const hasFeatureRuntime = isStandaloneHtml
  const generatedBridgeId = useId()
  const inlineEditBridgeId = bridgeId ?? generatedBridgeId
  const previewIframeRef = useRef<HTMLIFrameElement>(null)
  // The badge may only claim success over a preview that actually painted.
  // Painting is recorded per source; a source change invalidates the previous
  // paint during render (the React "adjust state when a prop changes"
  // pattern), so a reloading frame never shows a stale badge.
  // A paint recorded before the source arrived (`''`, the server document)
  // is resolved below, once the visible frame's URL is known.
  const [paintedSource, setPaintedSource] = useState<string | null>(null)
  if (
    paintedSource !== null &&
    paintedSource !== '' &&
    paintedSource !== previewSource
  ) {
    setPaintedSource(null)
  }
  const previewStorage = usePreviewStorageBridge(
    previewIframeRef,
    sessionId,
    inlineEditBridgeId,
    previewSource,
  )
  // Built lazily by the query only on a cache miss — a document the server
  // already registered during SSR is never rebuilt in the browser.
  const previewDocumentInput = useMemo<PreviewDocumentInput | null>(
    () =>
      isStandaloneHtml
        ? {
            previewSource,
            bridgeId: inlineEditBridgeId,
            storage: previewStorage,
            ...(reportHealth ? { reportHealth: true } : {}),
            // Session replay inside the owner's preview, where the dashboard
            // itself is recorded (never published sites).
            ...(reportHealth && typeof window !== 'undefined'
              ? { recorder: previewRecorderFor(window.location.origin) }
              : {}),
          }
        : null,
    [
      isStandaloneHtml,
      previewSource,
      inlineEditBridgeId,
      previewStorage,
      reportHealth,
    ],
  )
  const {
    url: previewDocumentUrl,
    failed: previewDocumentFailed,
    retry: retryPreviewDocument,
  } = usePreviewDocumentUrl(
    previewDocumentInput,
    buildPreviewDocument,
    serverDocumentUrl,
  )
  // A newer document loads in a hidden second frame and replaces the visible
  // one only after route + scroll are restored in it (no blank, no jump).
  const {
    activeUrl: activePreviewUrl,
    pendingUrl: pendingPreviewUrl,
    promote: promotePendingPreview,
  } = usePreviewFrameSwap(previewDocumentUrl)
  // The server document painted before the source arrived is this source's
  // document for as long as the frame still shows it.
  const previewPainted =
    paintedSource !== null &&
    (paintedSource === previewSource ||
      (paintedSource === '' &&
        serverDocumentUrl !== null &&
        activePreviewUrl === serverDocumentUrl))
  // Source not in the browser yet, but its document is already being served.
  const showsServerDocument =
    previewSource.trim().length === 0 && activePreviewUrl !== null
  const pendingIframeRef = useRef<HTMLIFrameElement>(null)
  // A frame whose preview document the server no longer holds (expired, a
  // deploy restarted the process, or the browser restored an old frame URL
  // on reload) reports it instead of leaving "not found" on screen: the
  // frame's own document is registered again (new URL, normal swap), or a
  // frame the browser pointed elsewhere is put back on its document. Each
  // missing document is recovered at most once, so nothing can loop.
  const recoveredPreviewDocsRef = useRef(new Set<string>())
  useEffect(() => {
    const handleMissingDocument = (event: MessageEvent<unknown>) => {
      if (!isPreviewDocMissingMessage(event.data)) return
      const frame = [previewIframeRef.current, pendingIframeRef.current].find(
        (candidate) =>
          candidate !== null && candidate.contentWindow === event.source,
      )
      if (!frame) return
      const { docId } = event.data
      if (recoveredPreviewDocsRef.current.has(docId)) return
      recoveredPreviewDocsRef.current.add(docId)
      const intendedSrc = frame.getAttribute('src')
      const framesOwnDocument =
        intendedSrc !== null &&
        intendedSrc.split('?')[0]?.endsWith(`/api/preview-doc/${docId}`)
      trackLogRocketEvent('preview_doc_missing', {
        docId,
        recovery: framesOwnDocument ? 'reregister' : 'restore-frame-src',
      })
      if (framesOwnDocument) retryPreviewDocument()
      else if (intendedSrc) frame.setAttribute('src', intendedSrc)
    }
    window.addEventListener('message', handleMissingDocument)
    return () => window.removeEventListener('message', handleMissingDocument)
  }, [retryPreviewDocument])
  // Health reports from this preview's own frames: the generated page runs
  // in a sandbox session replay cannot record, so its errors, failed assets
  // and blank/unstyled renders are filed here — on the owner's LogRocket
  // timeline and in the server logs.
  useEffect(() => {
    if (!reportHealth) return
    const handleHealth = (event: MessageEvent<unknown>) => {
      if (!isPreviewHealthMessage(event.data)) return
      const fromOwnFrame = [
        previewIframeRef.current,
        pendingIframeRef.current,
      ].some(
        (candidate) =>
          candidate !== null && candidate.contentWindow === event.source,
      )
      if (!fromOwnFrame) return
      reportPreviewHealth(sessionId, event.data.events)
    }
    window.addEventListener('message', handleHealth)
    return () => window.removeEventListener('message', handleHealth)
  }, [reportHealth, sessionId])
  const lastScrollRef = useRef({ x: 0, y: 0 })
  const lastRouteRef = useRef<string | null>(null)
  const swapTimerRef = useRef<number | undefined>(undefined)
  const swapFrameRef = useRef<Window | null>(null)
  const scrollRequestRef = useRef<{
    id: string
    resolve: (position: { x: number; y: number }) => void
  } | null>(null)
  const imagePreviewObserverRef = useRef<MutationObserver | null>(null)
  const awaitingPreferredRouteRef = useRef<string | null>(null)

  const sendPreferredRoute = useCallback(() => {
    const route = normalizePreviewRoute(preferredRoute)
    const target = previewIframeRef.current?.contentWindow
    if (!route || !target || !supportsPreferredRoute(previewSource))
      return false
    awaitingPreferredRouteRef.current = route
    target.postMessage(
      {
        bridgeId: inlineEditBridgeId,
        type: 'ship-fast-preview-navigate',
        route,
      },
      '*',
    )
    return true
  }, [inlineEditBridgeId, preferredRoute, previewSource])

  useEffect(
    () => () => {
      imagePreviewObserverRef.current?.disconnect()
      imagePreviewObserverRef.current = null
    },
    [],
  )

  // Swap the restored hidden frame in. Reveal counts as the paint: the
  // visible document is now the new version.
  const finishPreviewSwap = useCallback(() => {
    window.clearTimeout(swapTimerRef.current)
    swapTimerRef.current = undefined
    swapFrameRef.current = null
    promotePendingPreview()
    setPaintedSource(previewSource)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => onPreviewReady?.())
    })
  }, [onPreviewReady, previewSource, promotePendingPreview])

  useEffect(() => () => window.clearTimeout(swapTimerRef.current), [])

  const sendInlineEditMode = useCallback(() => {
    previewIframeRef.current?.contentWindow?.postMessage(
      {
        type: 'ship-fast-inline-edit-mode',
        active: editMode,
        bridgeId: inlineEditBridgeId,
      },
      '*',
    )
  }, [editMode, inlineEditBridgeId])

  const commitIframeTextEdit = useCallback(() => {
    previewIframeRef.current?.contentWindow?.postMessage(
      { type: 'ship-fast-inline-edit-commit', bridgeId: inlineEditBridgeId },
      '*',
    )
  }, [inlineEditBridgeId])

  const cancelIframeTextEdit = useCallback(() => {
    previewIframeRef.current?.contentWindow?.postMessage(
      { type: 'ship-fast-inline-edit-cancel', bridgeId: inlineEditBridgeId },
      '*',
    )
  }, [inlineEditBridgeId])

  useEffect(() => {
    onCommitText?.(commitIframeTextEdit, cancelIframeTextEdit)
  }, [cancelIframeTextEdit, commitIframeTextEdit, onCommitText])

  useEffect(() => {
    sendInlineEditMode()
  }, [sendInlineEditMode, previewSource])

  // A server-rendered frame (its URL seeded by the generate route loader) can
  // finish loading before hydration attaches `onLoad`, and that load event is
  // never replayed. Ask the frame's runtime once after mount: it only answers
  // when it is running, so an answer means the document already loaded. If
  // the frame is still loading, the probe is dropped and `onLoad` fires as
  // usual; a second ready signal is harmless.
  const loadProbeSentRef = useRef(false)
  useEffect(() => {
    if (loadProbeSentRef.current) return
    loadProbeSentRef.current = true
    previewIframeRef.current?.contentWindow?.postMessage(
      {
        bridgeId: inlineEditBridgeId,
        type: 'ship-fast-preview-get-scroll',
        requestId: HYDRATION_LOAD_PROBE_ID,
      },
      '*',
    )
  }, [inlineEditBridgeId])

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      const iframe = previewIframeRef.current
      if (!iframe || !event.data || typeof event.data !== 'object') return
      if (
        (event.data as { bridgeId?: unknown }).bridgeId !== inlineEditBridgeId
      )
        return

      const bridgeType = (event.data as { type?: unknown }).type
      if (bridgeType === 'ship-fast-preview-scroll') {
        const { x, y, requestId } = event.data as {
          x?: unknown
          y?: unknown
          requestId?: unknown
        }
        if (
          event.source === iframe.contentWindow &&
          typeof x === 'number' &&
          typeof y === 'number'
        ) {
          lastScrollRef.current = { x, y }
          if (requestId === HYDRATION_LOAD_PROBE_ID) {
            sendInlineEditMode()
            handlePreviewFrameLoad()
            return
          }
          const request = scrollRequestRef.current
          if (request && request.id === requestId) request.resolve({ x, y })
          if (requestId === undefined) {
            onPreviewScroll?.({ x, y, viewportHeight: iframe.clientHeight })
          }
        }
        return
      }
      if (bridgeType === 'ship-fast-preview-scroll-restored') {
        if (
          event.source !== null &&
          event.source === swapFrameRef.current &&
          event.source === pendingIframeRef.current?.contentWindow
        )
          finishPreviewSwap()
        return
      }

      if (isIframePreviewEditContextMessage(event.data)) {
        if (event.source !== iframe.contentWindow) return
        lastRouteRef.current = normalizePreviewRoute(
          event.data.context.activeRoute,
        )
        const reportedRoute = normalizePreviewRoute(
          event.data.context.activeRoute,
        )
        const activeRoute =
          reportedRoute && reportedRoute !== '/'
            ? reportedRoute
            : normalizePreviewRoute(preferredRoute) ||
              findInitialRoute(previewSource)
        onEditContextChange?.({ ...event.data.context, activeRoute })
        return
      }

      if (isIframePreviewLayoutTelemetryMessage(event.data)) {
        if (event.source !== iframe.contentWindow) return
        reportViewportFit(event.data.telemetry)
        onPreviewTelemetry?.(event.data.telemetry)
        return
      }

      if (isIframePreviewLifecycleMessage(event.data)) {
        if (event.source !== iframe.contentWindow) return
        if (event.data.type === 'ship-fast-preview-failed') {
          onPreviewFailed?.(event.data.error ?? 'HTML preview failed')
          return
        }
        const mountedRoute = normalizePreviewRoute(event.data.activeRoute)
        if (
          awaitingPreferredRouteRef.current !== null &&
          mountedRoute !== awaitingPreferredRouteRef.current
        ) {
          return
        }
        awaitingPreferredRouteRef.current = null
        setPaintedSource(previewSource)
        onPreviewReady?.()
        return
      }

      if (isIframeInlineEditTextChangeMessage(event.data)) {
        const proxy = createElementProxy(event.data.element.outerHTML)
        if (!proxy) return
        onTextChange?.({
          oldText: event.data.oldText,
          newText: event.data.newText,
          element: proxy,
          occurrenceIndex: event.data.occurrenceIndex,
        })
        return
      }

      if (!isIframeInlineEditSelectionMessage(event.data)) return

      const proxy = createElementProxy(event.data.element.outerHTML)
      if (!proxy) return
      imagePreviewObserverRef.current?.disconnect()
      imagePreviewObserverRef.current = null
      if (proxy instanceof HTMLImageElement) {
        const elementPath = event.data.selection.elementPath
        const observer = new MutationObserver(() => {
          previewIframeRef.current?.contentWindow?.postMessage(
            {
              type: 'ship-fast-inline-edit-image-preview',
              bridgeId: inlineEditBridgeId,
              elementPath,
              src: proxy.src,
            },
            '*',
          )
        })
        observer.observe(proxy, { attributes: true, attributeFilter: ['src'] })
        imagePreviewObserverRef.current = observer
      }
      if (event.data.element.textEditable) {
        proxy.setAttribute('contenteditable', 'true')
      }
      const frameRect = iframe.getBoundingClientRect()
      const localRect = event.data.selection.boundingBox
      const boundingBox = {
        x: frameRect.left + localRect.x,
        y: frameRect.top + localRect.y,
        width: localRect.width,
        height: localRect.height,
      }
      const selection = { ...event.data.selection, boundingBox }
      const anchorRect = new DOMRect(
        boundingBox.x,
        boundingBox.y,
        boundingBox.width,
        boundingBox.height,
      )

      onSectionSelect?.(selection)
      onElementActivate?.(proxy, anchorRect)
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [
    inlineEditBridgeId,
    onEditContextChange,
    onElementActivate,
    onPreviewReady,
    onPreviewFailed,
    onPreviewTelemetry,
    onPreviewScroll,
    preferredRoute,
    onSectionSelect,
    onTextChange,
    previewSource,
    finishPreviewSwap,
  ])

  useEffect(() => {
    if (!hasFeatureRuntime || !sendPreferredRoute()) return
  }, [hasFeatureRuntime, sendPreferredRoute, previewSource])

  useEffect(() => {
    if (sourceUrl || isStandaloneHtmlDocument(previewSource)) return
    if (!previewSource.trim()) return
    const frame = window.requestAnimationFrame(() => onPreviewReady?.())
    return () => window.cancelAnimationFrame(frame)
  }, [onPreviewReady, previewSource, sourceUrl])

  const postTheme = useCallback(
    (win: Window) =>
      win.postMessage(
        {
          type: 'ship-fast-theme-update',
          themeStyles: themeStyles
            ? { light: themeStyles.light, dark: themeStyles.dark }
            : null,
          isDark,
        },
        '*',
      ),
    [themeStyles, isDark],
  )
  const postLogo = useCallback(
    (win: Window) =>
      win.postMessage(
        { type: 'ship-fast-logo-update', logoSrc: selectedLogoSrc },
        '*',
      ),
    [selectedLogoSrc],
  )

  // Send theme updates to the preview iframe via postMessage.
  // The iframe is sandboxed (no allow-same-origin) so we can't access
  // contentDocument directly — postMessage works across the sandbox boundary.
  useEffect(() => {
    if (!hasFeatureRuntime) return
    const iframe = previewIframeRef.current
    if (!iframe) return

    const sendTheme = () => {
      const win = iframe.contentWindow
      if (!win) return
      postTheme(win)
    }

    // Send immediately (iframe may already be loaded)
    sendTheme()
    // Also send on load event (covers initial load + reloads)
    const handleLoad = () => sendTheme()
    iframe.addEventListener('load', handleLoad)
    return () => iframe.removeEventListener('load', handleLoad)
  }, [hasFeatureRuntime, postTheme, activePreviewUrl, previewSource])

  // Forward page navigation from the dashboard URL bridge to the preview iframe.
  // When the user clicks a nav link in the dashboard, the URL changes via pushState
  // and pageFromUrl updates. We forward this to the iframe so the generated
  // component can switch its internal page state.
  const urlBridge = useContext(PreviewUrlBridgeContext)
  useEffect(() => {
    if (!hasFeatureRuntime) return
    const iframe = previewIframeRef.current
    if (!iframe) return
    const win = iframe.contentWindow
    if (!win) return
    // pageFromUrl is null for home page, or a slug like 'pricing' for sub-pages
    const page = urlBridge?.pageFromUrl ?? null
    win.postMessage({ type: 'ship-fast-navigate', page }, '*')
  }, [hasFeatureRuntime, urlBridge?.pageFromUrl, previewSource])

  // Heal revisions patch the persisted source in place — no iframe remount.
  // The open frame only re-fetches its broken/generated images; the healed
  // HTML shows on the next open. Morphing the live DOM to the healed source
  // (removed 2026-11-07) re-inserted everything the page's own scripts had
  // removed or changed after load, and those scripts never ran again: a
  // preloader the site had dismissed came back over the whole site (staging,
  // halloween-decor-shop, ~17 s after paint: all black with the logo).
  const lastMediaRevisionRef = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (mediaRevision === undefined) return
    if (lastMediaRevisionRef.current === undefined) {
      lastMediaRevisionRef.current = mediaRevision
      return
    }
    if (lastMediaRevisionRef.current === mediaRevision) return
    lastMediaRevisionRef.current = mediaRevision
    previewIframeRef.current?.contentWindow?.postMessage(
      { type: 'ship-fast-media-refresh', revision: mediaRevision },
      '*',
    )
  }, [mediaRevision])

  // Send selected brand logo to the preview iframe via postMessage.
  // The iframe listener swaps img.src inside [data-slot="logo-image"] elements.
  useEffect(() => {
    if (!hasFeatureRuntime) return
    const iframe = previewIframeRef.current
    if (!iframe) return

    const sendLogo = () => {
      const win = iframe.contentWindow
      if (!win) return
      postLogo(win)
    }

    sendLogo()
    const handleLoad = () => sendLogo()
    iframe.addEventListener('load', handleLoad)
    return () => iframe.removeEventListener('load', handleLoad)
  }, [hasFeatureRuntime, postLogo, activePreviewUrl, previewSource])

  // The badge overlay is only shown when rendering generated source directly
  // (no sourceUrl). When an iframe is used, the underlying HTML may already
  // have a badge baked in by the export/deployment path — adding an overlay
  // there would produce a double badge.
  const showBadgeOverlay = !sourceUrl

  // Preview readiness derives from the iframe lifecycle, never from a
  // postMessage an injected bridge could drop (CSP, crash, race). `onLoad`
  // fires on every path — sandboxed src and data-URL srcDoc alike; the double
  // rAF defers the signal past the next paint so the reveal crossfades onto
  // rendered pixels instead of a white frame. Best effort: if rAF is
  // unavailable the signal fires immediately — a reveal one frame early beats
  // a reveal that never comes.
  const schedulePreviewReady = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => onPreviewReady?.())
    })
  }

  // Ask the visible frame where it is RIGHT NOW. The last pushed
  // `ship-fast-preview-scroll` can be stale (throttled, or sent before a
  // programmatic jump), so the swap does not rely on event timing. Falls back
  // to the last reported offset if the frame does not answer in time.
  const readLiveScroll = () =>
    new Promise<{ x: number; y: number }>((resolve) => {
      const target = previewIframeRef.current?.contentWindow
      if (!target) {
        resolve(lastScrollRef.current)
        return
      }
      const id = `${Date.now()}-${Math.random()}`
      const done = (position: { x: number; y: number }) => {
        window.clearTimeout(timer)
        if (scrollRequestRef.current?.id === id) scrollRequestRef.current = null
        resolve(position)
      }
      const timer = window.setTimeout(
        () => done(lastScrollRef.current),
        LIVE_SCROLL_TIMEOUT_MS,
      )
      scrollRequestRef.current = { id, resolve: done }
      target.postMessage(
        {
          bridgeId: inlineEditBridgeId,
          type: 'ship-fast-preview-get-scroll',
          requestId: id,
        },
        '*',
      )
    })

  // The hidden frame finished loading. Hand it everything the visible one had
  // (theme, logo, edit mode, route, scroll offset), then swap on its ack. The
  // timeout keeps a stalled ack (background tab, dead runtime) from pinning
  // the old version on screen forever.
  const handlePendingFrameLoad = () => {
    const win = pendingIframeRef.current?.contentWindow
    if (!win) return
    window.clearTimeout(swapTimerRef.current)
    swapFrameRef.current = win
    swapTimerRef.current = window.setTimeout(() => {
      if (swapFrameRef.current === win) finishPreviewSwap()
    }, PENDING_SWAP_TIMEOUT_MS)
    void readLiveScroll().then((scroll) => {
      if (swapFrameRef.current !== win) return
      postTheme(win)
      postLogo(win)
      win.postMessage(
        {
          type: 'ship-fast-inline-edit-mode',
          active: editMode,
          bridgeId: inlineEditBridgeId,
        },
        '*',
      )
      const route = normalizePreviewRoute(
        lastRouteRef.current ?? preferredRoute,
      )
      if (route && route !== '/' && supportsPreferredRoute(previewSource)) {
        win.postMessage(
          {
            bridgeId: inlineEditBridgeId,
            type: 'ship-fast-preview-navigate',
            route,
          },
          '*',
        )
      }
      win.postMessage(
        { type: 'ship-fast-navigate', page: urlBridge?.pageFromUrl ?? null },
        '*',
      )
      win.postMessage(
        {
          bridgeId: inlineEditBridgeId,
          type: 'ship-fast-preview-restore-scroll',
          ...scroll,
        },
        '*',
      )
    })
  }

  const handlePreviewFrameLoad = () => {
    setPaintedSource(previewSource)
    schedulePreviewReady()
  }

  return (
    <div className="relative size-full">
      <LakebedSessionProvider
        anonymousOwnerSecret={anonymousOwnerSecret}
        sessionId={sessionId}
      >
        <DirectPreview
          themeStyles={themeStyles}
          isDark={isDark}
          deviceMode={deviceMode}
          previewToolMode={previewToolMode}
          onPreviewSelect={onPreviewSelect}
        >
          {sourceUrl && !selectedLogoSrc ? (
            <iframe
              title="Generated website preview"
              className="size-full border-0 bg-transparent"
              // `allow-popups-to-escape-sandbox` lets a popup opened by the
              // generated page run UNSANDBOXED, which defeats the sandbox for
              // anything the page can trigger a window.open on. The preview
              // never needs an unsandboxed child.
              sandbox="allow-forms allow-popups allow-scripts"
              src={sourceUrl}
              onLoad={handlePreviewFrameLoad}
            />
          ) : isStandaloneHtml || showsServerDocument ? (
            // The transformed document round-trips through /api/preview-doc so
            // the iframe loads a real HTTP page — sandboxed data:/blob: docs
            // paint blank on Chromium 153+. The route's CSP `sandbox`
            // directive re-establishes the opaque origin, so generated inline
            // handlers / eval / template literals still run unmodified. The
            // frame only mounts once the URL exists: an early about:blank
            // load would be reported as a paint.
            activePreviewUrl ? (
              // Keyed by URL so the pending frame keeps its DOM (no reload)
              // when it is promoted to the visible slot.
              [activePreviewUrl, pendingPreviewUrl].map((frameUrl) => {
                if (!frameUrl) return null
                const isActive = frameUrl === activePreviewUrl
                return (
                  <iframe
                    key={frameUrl}
                    ref={isActive ? previewIframeRef : pendingIframeRef}
                    data-inline-edit-bridge-id={inlineEditBridgeId}
                    data-preview-frame={isActive ? 'active' : 'pending'}
                    aria-hidden={isActive ? undefined : true}
                    title="Generated website preview"
                    // The pending frame must keep laying out and running
                    // (visibility, not display:none) so it can restore scroll.
                    className={
                      isActive
                        ? 'size-full border-0 bg-transparent'
                        : 'pointer-events-none invisible absolute inset-0 size-full border-0 bg-transparent'
                    }
                    sandbox="allow-forms allow-popups allow-scripts allow-modals"
                    src={frameUrl}
                    onLoad={() => {
                      if (!isActive) {
                        handlePendingFrameLoad()
                        return
                      }
                      sendInlineEditMode()
                      handlePreviewFrameLoad()
                    }}
                  />
                )
              })
            ) : previewDocumentFailed ? (
              <div
                role="alert"
                className="flex size-full flex-col items-center justify-center gap-3 bg-background p-8 text-center text-sm text-muted-foreground"
              >
                <p>The preview couldn&apos;t be loaded.</p>
                <button
                  type="button"
                  onClick={retryPreviewDocument}
                  className="rounded-full border border-border px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div
                role="status"
                className="flex size-full items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground"
              >
                Generating preview…
              </div>
            )
          ) : previewSource && previewSource.trim().length > 0 ? (
            <div
              role="status"
              className="flex size-full items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground"
            >
              Unsupported source format
            </div>
          ) : (
            <div
              role="status"
              className="flex size-full items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground"
            >
              Generating preview…
            </div>
          )}
        </DirectPreview>
      </LakebedSessionProvider>
      {isLocalizing ? (
        <div
          aria-label="Translating preview"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-10 animate-in fade-in duration-150 bg-cyan-300/15 backdrop-blur-[1px]"
          role="status"
        />
      ) : null}
      {showBadgeOverlay && previewPainted && (
        <ShipFastPreviewBadge sessionId={sessionId} />
      )}
    </div>
  )
}
