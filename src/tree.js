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

// Label for the book's `dom-tree` format.
export function domTreeLabel(node) {
  switch (node.nodeType) {
    case 1: {
      let s = prefix(node.namespaceURI) + node.localName;
      for (const attr of node.attributes) {
        s += ` ${prefix(attr.namespaceURI)}${attr.localName}="${attr.value}"`;
      }
      return s;
    }
    case 3:
      return `#text: ${oneLine(node.data)}`;
    case 4:
      return `#cdata-section: ${oneLine(node.data)}`;
    case 7:
      return `#processing-instruction ${node.target}: ${oneLine(node.data)}`;
    case 8:
      return `#comment: ${oneLine(node.data)}`;
    case 9:
      return '#document';
    case 10:
      return `DOCTYPE: ${node.name}`;
    case 11:
      if (isShadowRoot(node)) return `#shadow-root (${node.mode})`;
      return '#document-fragment (template contents)';
    default:
      return `#node (${node.nodeType})`;
  }
}

// Same labels as the tree view, but none for elements in no namespace or
// other namespaces.
function prefix(namespaceURI) {
  const label = SHORT_NS.get(namespaceURI);
  return label ? `${label} ` : '';
}

// Character data on one line. Every ASCII whitespace character is shown with a
// symbol (␣ space, ⏎ newline, ␉ tab, ␌ form feed, ␍ carriage return), except a
// single space between two other characters, and so is every other C0 control
// and DEL, as Unicode's Control Pictures (␀, ␁, ..., ␡). That keeps whitespace
// visible and safe from editors that strip trailing spaces. Long data is cut to
// 80 characters.
function symbolize(data) {
  const ws = /[\t\n\f\r ]/;
  return data.replace(/[\x00-\x20\x7F]/g, (ch, i) => {
    if (ch === ' ') return i > 0 && !ws.test(data[i - 1]) && i + 1 < data.length && !ws.test(data[i + 1]) ? ' ' : '␣';
    if (ch === '\n') return '⏎';
    if (ch === '\x7F') return '␡';
    return String.fromCharCode(0x2400 + ch.charCodeAt(0));
  });
}

function oneLine(data) {
  const line = symbolize(data);
  return line.length > 80 ? line.substring(0, 77) + '...' : line;
}

// Serializes `root` in the book's `dom-tree` format (without the fence).
export function domTree(root, closedRoots) {
  const lines = [];
  const walk = (node, indent, branch) => {
    lines.push(indent + branch + (node.nodeType === 9 ? documentInfo(node) : domTreeLabel(node)));
    const kids = childrenOf(node, closedRoots);
    const childIndent = indent + (branch === '' ? '' : branch === '└── ' ? '    ' : '│   ');
    kids.forEach((kid, i) => {
      walk(kid, childIndent, i === kids.length - 1 ? '└── ' : '├── ');
    });
  };
  walk(root, '', '');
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

// Short namespace label, or null for none: HTML elements and attributes in
// no namespace get none; elements in no namespace get "null".
export function shortNs(namespaceURI, isElement) {
  if (namespaceURI == null || namespaceURI === '') return isElement ? 'null' : null;
  if (isElement && namespaceURI === NS.html) return null;
  return SHORT_NS.get(namespaceURI) ?? `{${namespaceURI}}`;
}

const WS = new Map([
  [' ', '␣'],
  ['\n', '⏎'],
  ['\t', '␉'],
  ['\r', '␍'],
  ['\f', '␌'],
]);

// Whitespace-only text gets visible symbols, as in the standard's examples.
export function visibleText(data) {
  if (!/^[\t\n\f\r ]+$/.test(data)) return data;
  return [...data].map(ch => WS.get(ch)).join('');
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

// Builds the `ul.domTree` for `root`'s children in `doc`.
//
// By default this is what the book renders for the `dom-tree` serialization:
// the same labels, whitespace symbols and cut text, so the view and a copied
// fence look the same. What the format can't hold (DOCTYPE identifiers, shadow
// root flags other than the mode, qualified names and namespaces that have no
// label, the rest of cut text) goes in tooltips, with `titles`.
//
// With `spec`, it's the markup the HTML standard uses instead: `data-x=""`,
// literal whitespace except in whitespace-only text, every namespace labeled,
// DOCTYPE identifiers shown, and no tooltips.
function builder(doc, closedRoots, { titles = true, recurse = true, spec = false } = {}) {
  titles &&= !spec;
  const el = (name, attrs, ...kids) => {
    const e = doc.createElement(name);
    for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  const x = spec ? { 'data-x': '' } : {};
  const tip = title => (titles && title ? { title } : {});
  const code = (text, attrs) => el('code', attrs, text);
  // Character data: as in the standard with `spec` (symbols only for
  // whitespace-only text), otherwise as in the format, with the whole data in
  // the tooltip when it's cut.
  const data = (text, isText) => spec
    ? el('span', x, isText ? visibleText(text) : text)
    : el('span', tip(symbolize(text).length > 80 ? text : null), oneLine(text));
  const nsLabelEl = label => el('span', { class: 'ns' }, label);
  const elementNs = node => spec ? shortNs(node.namespaceURI, true) : SHORT_NS.get(node.namespaceURI);
  const attrNs = attr => spec ? shortNs(attr.namespaceURI, false) : SHORT_NS.get(attr.namespaceURI);

  const item = node => {
    const li = el('li', { class: `t${node.nodeType}` });
    switch (node.nodeType) {
      case 1: {
        const ns = elementNs(node);
        if (ns) li.append(nsLabelEl(ns), ' ');
        // A tooltip only where the label doesn't already say it all.
        const said = (n, label, isElement) => (!n.prefix || n.prefix === label) &&
          (label ? label === SHORT_NS.get(n.namespaceURI) : isElement ? n.namespaceURI === NS.html : !n.namespaceURI);
        const qname = (node.prefix ? `${node.prefix}:` : '') + node.localName;
        li.append(code(node.localName, tip(said(node, ns, true) ? null
          : qname + (node.namespaceURI ? ` (${node.namespaceURI})` : ' (no namespace)'))));
        for (const attr of node.attributes) {
          const label = attrNs(attr);
          const t2 = el('span', { ...x, class: 't2', ...tip(said(attr, label, false) ? null
            : `${attr.name} (${attr.namespaceURI})`) });
          if (label) t2.append(nsLabelEl(label), ' ');
          t2.append(code(attr.localName, { class: 'attribute name', ...x }), '="',
            code(attr.value, { class: 'attribute value', ...x }), '"');
          li.append(' ', t2);
        }
        break;
      }
      case 3:
        li.append(code('#text'), ': ', data(node.data, true));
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
        li.append('DOCTYPE: ', code(node.name, { ...x, ...tip(ids ? `${node.name}${ids}` : null) }));
        if (spec && node.publicId) li.append(' PUBLIC "', code(node.publicId, x), '"');
        if (spec && node.systemId) {
          li.append(node.publicId ? ' "' : ' SYSTEM "', code(node.systemId, x), '"');
        }
        break;
      }
      case 11:
        if (isShadowRoot(node)) {
          const flags = shadowFlags(node);
          li.append(code('#shadow-root', tip(flags === node.mode ? null : flags)),
            ` (${spec ? flags : node.mode})`);
        } else {
          li.append(code('#document-fragment'), ' (template contents)');
        }
        break;
      default:
        li.append(code(`#node (${node.nodeType})`));
    }
    const kids = recurse ? childrenOf(node, closedRoots) : [];
    if (kids.length) li.append(list(kids));
    return li;
  };
  const list = nodes => el('ul', null, ...nodes.map(item));
  return { item, list };
}

export function buildTree(root, doc, closedRoots, opts) {
  const ul = builder(doc, closedRoots, opts).list(childrenOf(root, closedRoots));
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

// The tree as HTML to paste into the standard.
export function domTreeHTML(root, closedRoots, doc = document) {
  return buildTree(root, doc, closedRoots, { spec: true }).outerHTML;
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
