// Tree model shared by the tree view and the `dom-tree` serializer.

export const NS = {
  html: 'http://www.w3.org/1999/xhtml',
  svg: 'http://www.w3.org/2000/svg',
  mathml: 'http://www.w3.org/1998/Math/MathML',
  xlink: 'http://www.w3.org/1999/xlink',
  xmlns: 'http://www.w3.org/2000/xmlns/',
  xml: 'http://www.w3.org/XML/1998/namespace',
};

const NS_LABELS = new Map([
  [NS.svg, 'SVG'],
  [NS.mathml, 'MathML'],
  [NS.xlink, 'XLink'],
  [NS.xmlns, 'XMLNS'],
  [NS.xml, 'XML'],
]);

export function nsLabel(namespaceURI) {
  return NS_LABELS.get(namespaceURI) ?? null;
}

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
      return `#text: ${/^[\t\n\f\r ]+$/.test(node.data) ? visibleText(node.data) : collapse(node.data).trimEnd()}`;
    case 4:
      return `#cdata-section: ${collapse(node.data)}`;
    case 7:
      return `#processing-instruction ${node.target}: ${node.data}`;
    case 8:
      return `#comment: ${node.data}`;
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

function prefix(namespaceURI) {
  const label = nsLabel(namespaceURI);
  return label ? `(${label}) ` : '';
}

function collapse(data) {
  data = data.replace(/\s+/g, ' ');
  if (data.length > 80) data = data.substring(0, 77) + '...';
  return data;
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

// Builds the `ul.domTree` for `root`'s children in `doc`. With `titles`,
// elements and namespaced attributes get their qualified name and namespace
// as a tooltip (left out when copying).
function builder(doc, closedRoots, { titles = true, recurse = true } = {}) {
  const el = (name, attrs, ...kids) => {
    const e = doc.createElement(name);
    for (const [k, v] of Object.entries(attrs ?? {})) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  const code = (text, attrs) => el('code', attrs, text);
  const span = (text, attrs) => el('span', { 'data-x': '', ...attrs }, text);
  const nsLabelEl = label => el('span', { class: 'ns' }, label);
  const describe = (node, title) => (titles && title ? { title } : {});

  const item = node => {
    const li = el('li', { class: `t${node.nodeType}` });
    switch (node.nodeType) {
      case 1: {
        const ns = shortNs(node.namespaceURI, true);
        if (ns) li.append(nsLabelEl(ns), ' ');
        const qname = (node.prefix ? `${node.prefix}:` : '') + node.localName;
        const plainHTML = node.namespaceURI === NS.html && !node.prefix;
        li.append(code(node.localName, describe(node, plainHTML ? null
          : qname + (node.namespaceURI ? ` (${node.namespaceURI})` : ''))));
        for (const attr of node.attributes) {
          const t2 = el('span', { 'data-x': '', class: 't2', ...describe(attr,
            attr.namespaceURI ? `${attr.name} (${attr.namespaceURI})` : null) });
          const attrNs = shortNs(attr.namespaceURI, false);
          if (attrNs) t2.append(nsLabelEl(attrNs), ' ');
          t2.append(code(attr.localName, { class: 'attribute name', 'data-x': '' }), '="',
            code(attr.value, { class: 'attribute value', 'data-x': '' }), '"');
          li.append(' ', t2);
        }
        break;
      }
      case 3:
        li.append(code('#text'), ': ', span(visibleText(node.data)));
        break;
      case 4:
        li.append(code('#cdata-section'), ': ', span(node.data));
        break;
      case 7:
        li.append(code('#processing-instruction'), ': ', span(`${node.target} ${node.data}`));
        break;
      case 8:
        li.append(code('#comment'), ': ', span(node.data));
        break;
      case 10:
        li.append('DOCTYPE: ', code(node.name, { 'data-x': '' }));
        if (node.publicId) li.append(' PUBLIC "', code(node.publicId, { 'data-x': '' }), '"');
        if (node.systemId) {
          li.append(node.publicId ? ' "' : ' SYSTEM "', code(node.systemId, { 'data-x': '' }), '"');
        }
        break;
      case 11:
        if (isShadowRoot(node)) li.append(code('#shadow-root'), ` (${shadowFlags(node)})`);
        else li.append(code('#document-fragment'), ' (template contents)');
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

// One-line description of a node, e.g. for the log.
export function nodeLabel(node, doc = document) {
  if (node.nodeType === 9) return documentInfo(node);
  return builder(doc, null, { titles: false, recurse: false }).item(node).textContent;
}

// The tree as HTML to paste into the standard or the book.
export function domTreeHTML(root, closedRoots, doc = document) {
  return buildTree(root, doc, closedRoots, { titles: false }).outerHTML;
}

// Plain-text rendering of the tree view, for tests.
export function richTree(root, closedRoots, doc = document) {
  const lines = [root.nodeType === 9 ? documentInfo(root) : '#document-fragment'];
  const walk = (ul, depth) => {
    for (const li of ul.children) {
      let label = '';
      for (const kid of li.childNodes) if (kid.localName !== 'ul') label += kid.textContent;
      lines.push('  '.repeat(depth) + label);
      const sub = li.querySelector(':scope > ul');
      if (sub) walk(sub, depth + 1);
    }
  };
  walk(buildTree(root, doc, closedRoots, { titles: false }), 1);
  return lines.join('\n') + '\n';
}

// Renders the tree view into `container`.
export function renderTree(root, container, closedRoots) {
  const doc = container.ownerDocument;
  const info = doc.createElement('p');
  info.className = 'doc-info';
  info.textContent = root.nodeType === 9 ? documentInfo(root) : '';
  container.replaceChildren(info, buildTree(root, doc, closedRoots));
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
