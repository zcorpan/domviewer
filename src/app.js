import { renderTree, observableRoots, domTreeFence, domTreeHTML, nodeLabel } from './tree.js';
import { html5libTest, html5libProblem } from './html5lib.js';
import { encodeState, decodeState, DEFAULTS } from './permalink.js';

const $ = id => document.getElementById(id);
const input = $('markup');
const modeSelect = $('mode');
const typeSelect = $('xml-type');
const treeEl = $('tree');
const frameBox = $('frame-box');
const logEl = $('log');
const noticesEl = $('notices');
const statusEl = $('status');

const DEFAULT_SRC = '<!doctype html>\n<meta name="color-scheme" content="dark light">\n';
const MOBILE_SRC = DEFAULT_SRC + '<meta name="viewport" content="width=device-width, initial-scale=1">\n';
const MOBILE_SIZE = [390, 844];
const DEFAULT_HEIGHT = 300;
const DEBOUNCE_MS = 300;

let session = null; // the current view
let blobURL = null;
let frame = { mobile: false, width: null, height: null }; // rendered view size

function state() {
  return {
    mode: modeSelect.value, type: typeSelect.value, src: input.value,
    ...frame,
  };
}

// Notices about the current view (fallbacks, parse errors, limitations).
function setNotices(list) {
  noticesEl.replaceChildren(...list.map(({ text, kind }) => {
    const li = document.createElement('li');
    li.className = kind ?? 'note';
    li.textContent = text;
    return li;
  }));
}

function log(text, kind) {
  const li = document.createElement('li');
  if (kind) li.className = kind;
  li.textContent = text;
  logEl.append(li);
  li.scrollIntoView({ block: 'nearest' });
}

function isNode(value) {
  return value != null && typeof value === 'object' &&
    typeof value.nodeType === 'number' && 'nodeName' in value;
}

function fmt(value) {
  if (typeof value === 'string') return value;
  if (isNode(value)) return nodeLabel(value);
  if (value !== null && typeof value === 'object' && 'message' in value && 'name' in value) {
    return `${value.name}: ${value.message}`;
  }
  if (Array.isArray(value)) return `[${value.map(fmt).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    try { return JSON.stringify(value); } catch { /* fall through */ }
  }
  return String(value);
}

// Parser-created closed shadow roots can't be reached from script.
function closedRootNotice(src) {
  return /shadowrootmode\s*=\s*["']?closed/i.test(src)
    ? [{ text: 'Closed declarative shadow roots can’t be reached from script, so they aren’t shown.' }]
    : [];
}

function xmlErrors(doc) {
  const el = doc.getElementsByTagNameNS('*', 'parsererror')[0];
  if (!el) return [];
  const text = [...el.childNodes].map(n => n.textContent.trim()).filter(Boolean).join('\n');
  return [{ kind: 'error', text }];
}

// XML live documents are blob: URLs, so relative URLs don't resolve.
function relativeURLNotice(src) {
  return /\b(?:src|href|data)\s*=\s*["']?(?![a-z][a-z0-9+.-]*:|#|\/\/)[^\s"'>]/i.test(src)
    ? [{ text: 'Relative URLs don\u2019t resolve in this mode, because the document is a blob: URL.' }]
    : [];
}

class View {
  constructor(state) {
    this.state = state;
    this.closedRoots = new WeakMap();
    this.notices = [];
    this.observer = null;
    this.pending = false;
  }

  doc() { return null; }

  render() {
    this.pending = false;
    const doc = this.doc();
    if (!doc) {
      treeEl.textContent = 'The document isn’t accessible.';
      return;
    }
    renderTree(doc, treeEl, this.closedRoots);
  }

  stop() { this.observer?.disconnect(); }
}

class ParseView extends View {
  start() {
    const { mode, type, src } = this.state;
    const notices = closedRootNotice(src);
    if (mode === 'html-parse') {
      if (typeof Document.parseHTMLUnsafe === 'function') {
        this.document = Document.parseHTMLUnsafe(src);
      } else {
        this.document = new DOMParser().parseFromString(src, 'text/html');
        notices.unshift({ text: 'Document.parseHTMLUnsafe() isn’t supported, so this uses DOMParser: declarative shadow roots aren’t attached.' });
      }
    } else {
      this.document = new DOMParser().parseFromString(src, type);
      notices.unshift(...xmlErrors(this.document));
    }
    setNotices(notices);
    const p = document.createElement('p');
    p.className = 'placeholder';
    p.textContent = 'This mode parses without loading a document, so there’s nothing to render and scripts don’t run.';
    frameBox.replaceChildren(p);
    this.render();
  }

  doc() { return this.document; }
}

class LiveView extends View {
  start() {
    const { mode, type, src } = this.state;
    this.iframe = document.createElement('iframe');
    this.iframe.title = 'Rendered view';
    if (blobURL) URL.revokeObjectURL(blobURL);
    blobURL = null;
    setNotices(closedRootNotice(src));
    if (mode === 'html') {
      // document.write() rather than srcdoc: srcdoc documents are never in
      // quirks mode, and hooks don't survive a srcdoc navigation in Safari.
      frameBox.replaceChildren(this.iframe);
      const win = this.iframe.contentWindow;
      const doc = this.iframe.contentDocument;
      doc.open();
      // document.open() erases the window's event listeners, so hook after.
      this.hook(win);
      this.iframe.addEventListener('load', () => this.loaded());
      doc.write(src);
      doc.close();
      this.render();
    } else {
      // A src set before insertion is the first navigation away from the
      // initial about:blank, which reuses its Window, so the hooks installed
      // right after insertion are there while the document is parsed.
      blobURL = URL.createObjectURL(new Blob([src], { type }));
      this.iframe.src = blobURL;
      frameBox.replaceChildren(this.iframe);
      this.hook(this.iframe.contentWindow);
      this.iframe.addEventListener('load', () => this.loaded());
    }
  }

  hook(win) {
    if (!win || win.__domviewer === this) return;
    const view = this;
    const active = () => session === view;
    Object.defineProperty(win, '__domviewer', { value: this, configurable: true });
    win.w = (...args) => { if (active()) log(args.map(fmt).join(' ')); };
    win.addEventListener('error', e => {
      if (!active()) return;
      const where = e.lineno ? ` (line ${e.lineno}:${e.colno})` : '';
      log(`Uncaught ${e.error !== undefined && e.error !== null ? fmt(e.error) : e.message}${where}`, 'error');
    });
    win.addEventListener('unhandledrejection', e => {
      if (active()) log(`Unhandled rejection: ${fmt(e.reason)}`, 'error');
    });
    const proto = win.Element?.prototype;
    const attachShadow = proto?.attachShadow;
    if (attachShadow) {
      proto.attachShadow = function (init) {
        const root = attachShadow.call(this, init);
        if (init?.mode === 'closed') view.closedRoots.set(this, root);
        return root;
      };
    }
  }

  loaded() {
    if (session !== this) return;
    let win = null;
    try { win = this.iframe.contentWindow; void win.document; } catch { win = null; }
    if (win && win.__domviewer !== this) {
      this.hook(win);
      log('w() wasn’t available while the document was parsed.', 'note');
    }
    const notices = closedRootNotice(this.state.src);
    const doc = this.doc();
    if (doc && this.state.mode === 'xml') {
      notices.unshift(...xmlErrors(doc));
      notices.push(...relativeURLNotice(this.state.src));
    }
    setNotices(notices);
    this.render();
  }

  doc() {
    try { return this.iframe.contentDocument; } catch { return null; }
  }

  render() {
    super.render();
    const doc = this.doc();
    this.observer?.disconnect();
    if (!doc) return;
    this.observer ??= new MutationObserver(() => this.schedule());
    for (const root of observableRoots(doc, this.closedRoots)) {
      this.observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    }
  }

  schedule() {
    if (this.pending || session !== this) return;
    this.pending = true;
    setTimeout(() => { if (session === this) this.render(); }, 16);
  }
}

function update() {
  session?.stop();
  logEl.replaceChildren();
  const s = state();
  session = s.mode === 'html' || s.mode === 'xml' ? new LiveView(s) : new ParseView(s);
  session.start();
}

// The permalink link's href follows the state; the URL bar doesn't.
let linkSeq = 0;
async function updatePermalink() {
  clearPermalinkError();
  const seq = ++linkSeq;
  const hash = await encodeState(state());
  if (seq === linkSeq) $('permalink').href = hash;
}

let timer = 0;
function scheduleUpdate() {
  updatePermalink();
  clearTimeout(timer);
  timer = setTimeout(update, DEBOUNCE_MS);
}

// Non-live modes have nothing to render: the rendered view collapses and its
// controls are disabled (keeping their values). Back in a live mode it opens
// again, unless it was closed by hand while in a live mode.
const renderPane = $('render-pane');
let renderWanted = true;
const isLive = () => modeSelect.value === 'html' || modeSelect.value === 'xml';
renderPane.addEventListener('toggle', () => {
  if (isLive()) renderWanted = renderPane.open;
});

function syncModeControls() {
  const xml = modeSelect.value.startsWith('xml');
  $('xml-type-label').hidden = !xml;
  $('copy-html5lib').disabled = xml;
  const live = isLive();
  for (const id of ['frame-width', 'frame-height', 'mobile']) $(id).disabled = !live;
  renderPane.open = live && renderWanted;
}

// The status shows what a copy did for a few seconds, or a permalink error
// until the state or the URL changes.
let statusTimer = 0;
let permalinkError = false;
function setStatus(text, ms) {
  clearTimeout(statusTimer);
  statusEl.textContent = text;
  permalinkError = false;
  if (ms) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, ms);
}
function clearPermalinkError() {
  if (permalinkError) setStatus('');
}

// Problems are shown as validation bubbles. The copy buttons are submit
// buttons, without a form, only so that they can have one.
function report(el, message) {
  el.setCustomValidity(message);
  el.reportValidity();
}
// An element is invalid only while its problem is being reported.
document.addEventListener('focusout', e => e.target.setCustomValidity?.(''));

async function copy(text, what, button) {
  button.setCustomValidity('');
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`Copied ${what}.`, 3000);
  } catch (e) {
    report(button, `Couldn\u2019t copy: ${e.message}`);
  }
}

// Rendered view size. In mobile mode the frame has a fixed size, resizable in
// both directions, and the size is part of the permalink. Otherwise it's full
// width and resizable vertically; only sizes typed into the inputs are kept.
const widthInput = $('frame-width');
const heightInput = $('frame-height');
const mobileCheckbox = $('mobile');

function applyFrameSize() {
  const { mobile, width, height } = frame;
  frameBox.classList.toggle('mobile', mobile);
  frameBox.style.width = width ? `${width}px` : '';
  frameBox.style.height = `${height ?? DEFAULT_HEIGHT}px`;
  mobileCheckbox.checked = mobile;
}

function setFrame(next) {
  frame = next;
  applyFrameSize();
  updatePermalink();
}

new ResizeObserver(() => {
  // A collapsed section has no box; keep the last size.
  if (!frameBox.getClientRects().length) return;
  const { width, height } = frameBox.getBoundingClientRect();
  widthInput.value = Math.round(width);
  heightInput.value = Math.round(height);
  // A drag-resize is kept only in mobile mode.
  if (frame.mobile && (Math.round(width) !== frame.width || Math.round(height) !== frame.height)) {
    frame = { ...frame, width: Math.round(width), height: Math.round(height) };
    updatePermalink();
  }
}).observe(frameBox);

for (const el of [widthInput, heightInput]) {
  el.addEventListener('change', () => {
    const { width, height } = frameBox.getBoundingClientRect();
    const valid = v => Number.isFinite(v) && v > 0;
    const w = valid(widthInput.valueAsNumber) ? Math.round(widthInput.valueAsNumber) : Math.round(width);
    const h = valid(heightInput.valueAsNumber) ? Math.round(heightInput.valueAsNumber) : Math.round(height);
    widthInput.value = w;
    heightInput.value = h;
    setFrame({ ...frame, width: w, height: h });
  });
}
mobileCheckbox.addEventListener('change', () => {
  // Untouched default markup gets a viewport meta; nothing is ever removed.
  if (mobileCheckbox.checked && input.value === DEFAULT_SRC) {
    input.value = MOBILE_SRC;
    clearTimeout(timer);
    update();
  }
  setFrame(mobileCheckbox.checked
    ? { mobile: true, width: MOBILE_SIZE[0], height: MOBILE_SIZE[1] }
    : { mobile: false, width: null, height: null });
});

function looksMobile() {
  return matchMedia('(pointer: coarse)').matches || navigator.userAgentData?.mobile === true;
}

// Applies the state in the URL. With `blank`, a URL without state gives a
// blank session, which picks mobile mode from the environment.
async function loadFromURL({ blank = false } = {}) {
  let s = null;
  let error = null;
  try { s = await decodeState(location.hash); } catch (e) {
    error = `Couldn\u2019t read the permalink\u2019s ${e.param} parameter: ${e.message}`;
  }
  if (!s && blank) {
    const mobile = looksMobile();
    s = { ...DEFAULTS, src: mobile ? MOBILE_SRC : DEFAULT_SRC, mobile };
  }
  if (s) {
    modeSelect.value = s.mode;
    typeSelect.value = s.type;
    input.value = s.src;
    syncModeControls();
    setFrame(s.mobile
      ? { mobile: true, width: s.width ?? MOBILE_SIZE[0], height: s.height ?? MOBILE_SIZE[1] }
      : { mobile: false, width: s.width, height: s.height });
    clearTimeout(timer);
    update();
  }
  clearPermalinkError();
  if (error) {
    setStatus(error);
    permalinkError = true;
  }
}

$('reset').addEventListener('click', () => loadFromURL({ blank: true }));

input.addEventListener('input', scheduleUpdate);
input.addEventListener('input', () => input.setCustomValidity(''));
for (const select of [modeSelect, typeSelect]) {
  select.addEventListener('change', () => {
    syncModeControls();
    updatePermalink();
    clearTimeout(timer);
    update();
  });
}

function currentDoc() {
  return session?.doc();
}
$('copy-dom-tree').addEventListener('click', e => {
  const doc = currentDoc();
  if (doc) copy(domTreeFence(doc, session.closedRoots), 'the tree as dom-tree', e.target);
});
$('copy-dom-tree-ascii').addEventListener('click', e => {
  const doc = currentDoc();
  if (doc) copy(domTreeFence(doc, session.closedRoots, { ascii: true }), 'the tree as ASCII dom-tree', e.target);
});
$('copy-html5lib').addEventListener('click', e => {
  const doc = currentDoc();
  if (!doc) return;
  const { mode, src } = session.state;
  const problem = html5libProblem(src, doc, session.closedRoots);
  if (problem) {
    // Reported on the markup, with the line selected.
    $('markup-pane').open = true;
    if (problem.line !== null) {
      const lines = src.split('\n');
      const start = lines.slice(0, problem.line).join('\n').length + (problem.line && 1);
      input.setSelectionRange(start, start + lines[problem.line].length);
    }
    report(input, `Can\u2019t copy as html5lib-tests: ${problem.message}.`);
    return;
  }
  copy(html5libTest(src, doc, { scripting: mode === 'html', closedRoots: session.closedRoots }),
    'the tree as an html5lib-tests test', e.target);
});
$('copy-html').addEventListener('click', e => {
  const doc = currentDoc();
  if (doc) copy(domTreeHTML(doc, session.closedRoots), 'the tree as HTML', e.target);
});
$('copy-data-url').addEventListener('click', e => {
  const { mode, type, src } = state();
  const mime = mode.startsWith('xml') ? type : 'text/html';
  copy(`data:${mime};charset=utf-8,${encodeURIComponent(src)}`, 'the data: URL', e.target);
});
// Following our own permalink changes nothing, so it keeps a dragged size.
window.addEventListener('hashchange', () => {
  if (location.hash !== $('permalink').hash) loadFromURL();
  else clearPermalinkError();
});

loadFromURL({ blank: true });
