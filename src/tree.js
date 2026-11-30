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
      return `#text: ${collapse(node.data)}`;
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
    lines.push(indent + branch + domTreeLabel(node));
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

// Rich label for the tree view, as a list of [className, text] parts.
// Classes: name, ns, attr-name, attr-value, punct, data, ws, meta.
export function richLabel(node) {
  const parts = [];
  const add = (cls, text) => parts.push([cls, text]);
  switch (node.nodeType) {
    case 1: {
      addNs(add, node.namespaceURI, node.ownerDocument);
      add('name', node.prefix ? `${node.prefix}:${node.localName}` : node.localName);
      for (const attr of node.attributes) {
        add('punct', ' ');
        const label = nsLabel(attr.namespaceURI);
        if (label) add('ns', `(${label}) `);
        else if (attr.namespaceURI) add('ns', `{${attr.namespaceURI}} `);
        add('attr-name', attr.prefix ? `${attr.prefix}:${attr.localName}` : attr.localName);
        add('punct', '="');
        addVisible(add, 'attr-value', attr.value);
        add('punct', '"');
      }
      break;
    }
    case 3:
      add('meta', '#text: ');
      addVisible(add, 'data', node.data);
      break;
    case 4:
      add('meta', '#cdata-section: ');
      addVisible(add, 'data', node.data);
      break;
    case 7:
      add('meta', '#processing-instruction ');
      add('name', node.target);
      add('punct', ': ');
      addVisible(add, 'data', node.data);
      break;
    case 8:
      add('meta', '#comment: ');
      addVisible(add, 'data', node.data);
      break;
    case 9: {
      add('meta', '#document');
      const notes = [];
      if (node.compatMode === 'BackCompat') notes.push('quirks mode');
      if (node.contentType && node.contentType !== 'text/html') notes.push(node.contentType);
      if (notes.length) add('punct', ` (${notes.join(', ')})`);
      break;
    }
    case 10:
      add('meta', 'DOCTYPE: ');
      add('name', node.name);
      if (node.publicId) {
        add('punct', ' PUBLIC "');
        add('data', node.publicId);
        add('punct', '"');
      }
      if (node.systemId) {
        add('punct', node.publicId ? ' "' : ' SYSTEM "');
        add('data', node.systemId);
        add('punct', '"');
      }
      break;
    case 11:
      if (isShadowRoot(node)) {
        const flags = [node.mode];
        for (const flag of ['delegatesFocus', 'serializable', 'clonable']) {
          if (node[flag]) flags.push(flag);
        }
        if (node.slotAssignment === 'manual') flags.push('slotAssignment: manual');
        add('meta', '#shadow-root');
        add('punct', ` (${flags.join(', ')})`);
      } else {
        add('meta', '#document-fragment');
        add('punct', ' (template contents)');
      }
      break;
    default:
      add('meta', `#node (${node.nodeType})`);
  }
  return parts;
}

function addNs(add, namespaceURI, doc) {
  if (namespaceURI === NS.html) return;
  const label = nsLabel(namespaceURI);
  if (label) add('ns', `(${label}) `);
  else if (namespaceURI) add('ns', `{${namespaceURI}} `);
  else add('ns', '(no namespace) ');
}

const WS = new Map([
  [' ', '·'],
  ['\t', '→'],
  ['\n', '⏎'],
  ['\r', '␍'],
  ['\f', '␌'],
  ['\u00A0', '⍽'],
]);

// Splits `text` so whitespace becomes visible symbols in a `ws` part.
function addVisible(add, cls, text) {
  const re = /[\s\u0000-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2060\uFEFF]+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) add(cls, text.slice(last, m.index));
    add('ws', [...m[0]].map(ch => WS.get(ch) ??
      `\\u{${ch.codePointAt(0).toString(16).toUpperCase()}}`).join(''));
    last = m.index + m[0].length;
  }
  if (last < text.length || text === '') add(cls, text.slice(last));
}

// Plain-text rendering of the tree view, for tests.
export function richTree(root, closedRoots) {
  const lines = [];
  const walk = (node, depth) => {
    lines.push('  '.repeat(depth) + richLabel(node).map(([, t]) => t).join(''));
    for (const kid of childrenOf(node, closedRoots)) walk(kid, depth + 1);
  };
  walk(root, 0);
  return lines.join('\n') + '\n';
}

// Renders the tree view into `container` as nested lists.
export function renderTree(root, container, closedRoots) {
  const doc = container.ownerDocument;
  const build = node => {
    const li = doc.createElement('li');
    const label = doc.createElement('span');
    label.className = 'node';
    if (node.nodeType === 1 && node.namespaceURI) label.title = node.namespaceURI;
    for (const [cls, text] of richLabel(node)) {
      const span = doc.createElement('span');
      span.className = cls;
      span.textContent = text;
      label.append(span);
    }
    li.append(label);
    const kids = childrenOf(node, closedRoots);
    if (kids.length) {
      const ul = doc.createElement('ul');
      for (const kid of kids) ul.append(build(kid));
      li.append(ul);
    }
    return li;
  };
  const ul = doc.createElement('ul');
  ul.className = 'tree';
  ul.append(build(root));
  container.replaceChildren(ul);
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
