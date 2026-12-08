// Tree model shared by the tree view and the `dom-tree` serializer.

export const NS = {
  html: 'http://www.w3.org/1999/xhtml',
  svg: 'http://www.w3.org/2000/svg',
  mathml: 'http://www.w3.org/1998/Math/MathML',
  xlink: 'http://www.w3.org/1999/xlink',
  xmlns: 'http://www.w3.org/2000/xmlns/',
  xml: 'http://www.w3.org/XML/1998/namespace',
};

function isTemplate(node) {
  return node.nodeType === 1 && node.localName === 'template' &&
    node.namespaceURI === NS.html && node.content != null &&
    node.content.nodeType === 11;
}

function isShadowRoot(node) {
  return node.nodeType === 11 && node.host !== undefined && 'mode' in node;
}

// Children as shown in the tree: shadow root, then template contents, then
// child nodes. `closedRoots` maps hosts to closed shadow roots captured from
// `attachShadow()` (script can't otherwise reach them).
export function childrenOf(node, closedRoots) {
  const children = [];
  if (node.nodeType === 1) {
    const root = node.shadowRoot ?? closedRoots?.get(node);
    if (root) children.push(root);
    if (isTemplate(node)) children.push(node.content);
  }
  children.push(...node.childNodes);
  return children;
}

// Label for the book's `dom-tree` format. `parent` tells template contents
// apart from other document fragments.
export function domTreeLabel(node, parent) {
  switch (node.nodeType) {
    case 1: {
      let s = prefix(nsLabel(node.namespaceURI, true)) + encodeName(node.localName);
      for (const attr of node.attributes) {
        s += ` ${prefix(nsLabel(attr.namespaceURI, false))}${encodeName(attr.localName)}="${encodeValue(attr.value)}"`;
      }
      return s;
    }
    case 3:
      return `#text: ${encodeData(node.data)}`;
    case 4:
      return `#cdata-section: ${encodeData(node.data)}`;
    case 7:
      return `#processing-instruction ${node.target}: ${encodeData(node.data)}`;
    case 8:
      return `#comment: ${encodeData(node.data)}`;
    case 9:
      return '#document';
    case 10:
      return `DOCTYPE: ${node.name}`;
    case 11:
      if (isShadowRoot(node)) return `#shadow-root (${node.mode})`;
      return isTemplateContents(node, parent) ? '#document-fragment (template contents)' : '#document-fragment';
    default:
      return `#node (${node.nodeType})`;
  }
}

function isTemplateContents(node, parent) {
  return parent != null && isTemplate(parent) && parent.content === node;
}

function prefix(label) {
  return label ? `(${encode(label, ')')}) ` : '';
}

// Strings in the format are written on one line, and so that a line can only
// be read one way:
//
// - A backslash escapes the character after it: `\` itself, a literal symbol
//   (␣, ⏎ or a Control Picture, U+2400 to U+2421), and `specials`, the
//   characters that would otherwise end the string: `"=()` in names, `)` in
//   namespace labels, `"` in attribute values.
// - Every ASCII whitespace character is shown with a symbol (␣ space, ⏎
//   newline, ␉ tab, ␌ form feed, ␍ carriage return), except a single space
//   between two other characters, and so is every other C0 control and DEL, as
//   its Control Picture (␀, ␁, ..., ␡). That keeps them visible and safe from
//   editors that strip trailing spaces.
function encode(str, specials = '') {
  const ws = /[\t\n\f\r ]/;
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' || specials.includes(ch) || /[\u2400-\u2421\u2423\u23CE]/.test(ch)) out += `\\${ch}`;
    else if (ch === ' ') out += i > 0 && !ws.test(str[i - 1]) && i + 1 < str.length && !ws.test(str[i + 1]) ? ' ' : '␣';
    else if (ch === '\n') out += '⏎';
    else if (ch === '\x7F') out += '␡';
    else if (ch < ' ') out += String.fromCharCode(0x2400 + ch.charCodeAt(0));
    else out += ch;
  }
  return out;
}

const encodeName = name => encode(name, '"=()');
const encodeValue = value => encode(value, '"');

// Character data is also cut to 80 characters, ending in `...`. Data that
// itself ends in `...` gets its last dot escaped, so a bare `...` at the end
// always means the data was cut.
function encodeData(data) {
  return dataLine(data).line;
}

function dataLine(data) {
  let line = encode(data);
  if (line.endsWith('...')) line = `${line.slice(0, -1)}\\.`;
  return line.length > 80 ? { line: cut(line), cut: true } : { line, cut: false };
}

// Cuts `line` to 77 characters and `...`, without leaving half an escape.
function cut(line) {
  let kept = line.substring(0, 77);
  if (/(?:^|[^\\])(?:\\\\)*\\$/.test(kept)) kept = kept.slice(0, -1);
  return kept + '...';
}

// Serializes `root` in the book's `dom-tree` format (without the fence).
export function domTree(root, closedRoots) {
  const lines = [];
  const walk = (node, parent, indent, branch) => {
    lines.push(indent + branch + (node.nodeType === 9 ? documentInfo(node) : domTreeLabel(node, parent)));
    const kids = childrenOf(node, closedRoots);
    const childIndent = indent + (branch === '' ? '' : branch === '└── ' ? '    ' : '│   ');
    kids.forEach((kid, i) => {
      walk(kid, node, childIndent, i === kids.length - 1 ? '└── ' : '├── ');
    });
  };
  walk(root, null, '', '');
  return lines.join('\n') + '\n';
}

export function domTreeFence(root, closedRoots) {
  return '```dom-tree\n' + domTree(root, closedRoots) + '```';
}

// Tree view, in the structure of the HTML standard's `<ul class="domTree">`:
// one `li.t{nodeType}` per node, children in a nested `ul`.

const SHORT_NS = new Map([
  [NS.svg, 'svg'],
  [NS.mathml, 'math'],
  [NS.xlink, 'xlink'],
  [NS.xml, 'xml'],
  [NS.xmlns, 'xmlns'],
]);

// Namespace label, shown in parentheses before the name, or null for none:
// a short name for the common namespaces, `null` for elements in no
// namespace, and the namespace itself for others. HTML elements and attributes
// in no namespace have no label.
export function nsLabel(namespaceURI, isElement) {
  if (namespaceURI == null || namespaceURI === '') return isElement ? 'null' : null;
  if (isElement && namespaceURI === NS.html) return null;
  return SHORT_NS.get(namespaceURI) ?? namespaceURI;
}

function shadowFlags(root) {
  const flags = [root.mode];
  for (const flag of ['delegatesFocus', 'serializable', 'clonable']) {
    if (root[flag]) flags.push(flag);
  }
  if (root.slotAssignment === 'manual') flags.push('slotAssignment: manual');
  return flags.join(', ');
}

// Document-level information shown above the tree.
export function documentInfo(doc) {
  const notes = [];
  if (doc.compatMode === 'BackCompat') notes.push('quirks mode');
  if (doc.contentType && doc.contentType !== 'text/html') notes.push(doc.contentType);
  return '#document' + (notes.length ? ` (${notes.join(', ')})` : '');
}

// Builds the `ul.domTree` for `root`'s children in `doc`, as the book renders
// the `dom-tree` serialization: the same labels, whitespace symbols and cut
// text, so the view and a copied fence look the same. With `titles`, what the
// format can't hold goes in tooltips: DOCTYPE identifiers, shadow root flags
// other than the mode, prefixes, and the rest of cut text.
function builder(doc, closedRoots, { titles = true, recurse = true } = {}) {
  const el = (name, attrs, ...kids) => {
    const e = doc.createElement(name);
    for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v);
    e.append(...kids.filter(kid => kid !== ''));
    return e;
  };
  const tip = title => (titles && title ? { title } : {});
  const code = (text, attrs) => el('code', attrs, text);
  // Character data, with the whole data in the tooltip when it's cut.
  const data = text => {
    const { line, cut } = dataLine(text);
    return el('span', tip(cut ? text : null), line);
  };
  const nsLabelEl = label => el('span', { class: 'ns' }, prefix(label).slice(0, -1));
  // The qualified name as a tooltip, when there's a prefix the label doesn't show.
  const qname = (n, label) => tip(n.prefix && n.prefix !== label ? `${n.prefix}:${n.localName}` : null);

  const item = (node, parent) => {
    const li = el('li', { class: `t${node.nodeType}` });
    switch (node.nodeType) {
      case 1: {
        const ns = nsLabel(node.namespaceURI, true);
        if (ns) li.append(nsLabelEl(ns), ' ');
        li.append(code(encodeName(node.localName), qname(node, ns)));
        for (const attr of node.attributes) {
          const label = nsLabel(attr.namespaceURI, false);
          const t2 = el('span', { class: 't2', ...qname(attr, label) });
          if (label) t2.append(nsLabelEl(label), ' ');
          t2.append(code(encodeName(attr.localName), { class: 'attribute name' }), '="',
            code(encodeValue(attr.value), { class: 'attribute value' }), '"');
          li.append(' ', t2);
        }
        break;
      }
      case 3:
        li.append(code('#text'), ': ', data(node.data));
        break;
      case 4:
        li.append(code('#cdata-section'), ': ', data(node.data));
        break;
      case 7:
        li.append(code('#processing-instruction'), ': ', data(node.data));
        li.lastChild.textContent = `${node.target} ${li.lastChild.textContent}`;
        break;
      case 8:
        li.append(code('#comment'), ': ', data(node.data));
        break;
      case 10: {
        const ids = (node.publicId ? ` PUBLIC "${node.publicId}"` : '') +
          (node.systemId ? `${node.publicId ? '' : ' SYSTEM'} "${node.systemId}"` : '');
        li.append('DOCTYPE: ', code(node.name, tip(ids ? `${node.name}${ids}` : null)));
        break;
      }
      case 11:
        if (isShadowRoot(node)) {
          const flags = shadowFlags(node);
          li.append(code('#shadow-root', tip(flags === node.mode ? null : flags)),
            ` (${node.mode})`);
        } else {
          li.append(code('#document-fragment'));
          if (isTemplateContents(node, parent)) li.append(' (template contents)');
        }
        break;
      default:
        li.append(code(`#node (${node.nodeType})`));
    }
    const kids = recurse ? childrenOf(node, closedRoots) : [];
    if (kids.length) li.append(list(kids, node));
    return li;
  };
  const list = (nodes, parent) => el('ul', null, ...nodes.map(node => item(node, parent)));
  return { item, list };
}

export function buildTree(root, doc, closedRoots, opts) {
  const ul = builder(doc, closedRoots, opts).list(childrenOf(root, closedRoots), root);
  ul.className = 'domTree';
  return ul;
}

// The tree view: the root line, then the tree, as the book renders them.
export function buildView(root, doc, closedRoots, opts) {
  const div = doc.createElement('div');
  div.className = 'dom-tree';
  const p = doc.createElement('p');
  p.className = 'domTreeRoot';
  const [, name, notes] = /^(\S+)(?: (.*))?$/.exec(root.nodeType === 9 ? documentInfo(root) : domTreeLabel(root));
  const code = doc.createElement('code');
  code.textContent = name;
  p.append(code);
  if (notes) p.append(` ${notes}`);
  div.append(p, buildTree(root, doc, closedRoots, opts));
  return div;
}

// One-line description of a node, e.g. for the log.
export function nodeLabel(node, doc = document) {
  if (node.nodeType === 9) return documentInfo(node);
  return builder(doc, null, { titles: false, recurse: false }).item(node).textContent;
}

// The tree as HTML, as the book renders it.
export function domTreeHTML(root, closedRoots, doc = document) {
  return buildView(root, doc, closedRoots, { titles: false }).outerHTML;
}

// Plain-text rendering of the tree view, for tests: the root line, then one
// line per node, indented, with tooltips in brackets.
export function richTree(root, closedRoots, doc = document) {
  const view = buildView(root, doc, closedRoots);
  const lines = [view.firstChild.textContent];
  const walk = (ul, depth) => {
    for (const li of ul.children) {
      let label = '';
      const tips = [];
      for (const kid of li.childNodes) {
        if (kid.localName === 'ul') continue;
        label += kid.textContent;
        if (kid.nodeType === 1) {
          for (const e of [kid, ...kid.querySelectorAll('[title]')]) if (e.title) tips.push(`[${e.title}]`);
        }
      }
      lines.push('  '.repeat(depth) + [label, ...tips].join(' '));
      const sub = li.querySelector(':scope > ul');
      if (sub) walk(sub, depth + 1);
    }
  };
  walk(view.lastChild, 1);
  return lines.join('\n') + '\n';
}

// Renders the tree view into `container`.
export function renderTree(root, container, closedRoots) {
  container.replaceChildren(buildView(root, container.ownerDocument, closedRoots));
}

// Roots to observe for mutations: the document plus every shadow root and
// template contents in it.
export function observableRoots(root, closedRoots) {
  const roots = [root];
  const walk = node => {
    for (const kid of childrenOf(node, closedRoots)) {
      if (kid.nodeType === 11) roots.push(kid);
      walk(kid);
    }
  };
  walk(root);
  return roots;
}
