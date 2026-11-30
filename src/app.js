import { renderTree, observableRoots, domTreeFence, richLabel } from './tree.js';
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

const DEFAULT_SRC = '<!DOCTYPE html>\n<p>Hello <b>world</b></p>\n';
const DEBOUNCE_MS = 300;

let session = null; // the current view
let blobURL = null;

function state() {
  return { mode: modeSelect.value, type: typeSelect.value, src: input.value };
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
  if (isNode(value)) return richLabel(value).map(([, t]) => t).join('');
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

let urlSeq = 0;
async function updateURL() {
  const seq = ++urlSeq;
  const hash = await encodeState(state());
  if (seq === urlSeq) history.replaceState(null, '', hash);
}

let timer = 0;
function scheduleUpdate() {
  updateURL();
  clearTimeout(timer);
  timer = setTimeout(update, DEBOUNCE_MS);
}

function syncTypeVisibility() {
  $('xml-type-label').hidden = !modeSelect.value.startsWith('xml');
}

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    statusEl.textContent = `Copied ${what}.`;
  } catch (e) {
    statusEl.textContent = `Couldn’t copy: ${e.message}`;
  }
  setTimeout(() => { statusEl.textContent = ''; }, 3000);
}

async function loadFromURL() {
  let s = null;
  try { s = await decodeState(location.hash); } catch (e) {
    statusEl.textContent = `Couldn’t read the permalink: ${e.message}`;
  }
  s ??= { ...DEFAULTS, src: DEFAULT_SRC };
  modeSelect.value = s.mode;
  typeSelect.value = s.type;
  input.value = s.src;
  syncTypeVisibility();
  update();
}

input.addEventListener('input', scheduleUpdate);
for (const select of [modeSelect, typeSelect]) {
  select.addEventListener('change', () => {
    syncTypeVisibility();
    updateURL();
    clearTimeout(timer);
    update();
  });
}
$('copy-tree').addEventListener('click', () => {
  const doc = session?.doc();
  if (doc) copy(domTreeFence(doc, session.closedRoots), 'the tree as dom-tree');
});
$('copy-link').addEventListener('click', async () => {
  await updateURL();
  copy(location.href, 'the permalink');
});
window.addEventListener('hashchange', loadFromURL);

loadFromURL();
