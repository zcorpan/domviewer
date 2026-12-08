// The book's `dom-tree` renderer, from
// https://github.com/zcorpan/html-parser-book/blob/main/eleventy.config.mjs
// (CC BY 4.0), without its quirks-mode checks. The tests check that the tree
// view is what this renders from the `dom-tree` serialization.

const escapeHTML = (string) =>
  string
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Element lines are a namespace label, the name, then the attributes:
// "(svg) a (xlink) href="#"" is an SVG `a` element with an `href` attribute in
// the XLink namespace. The label is a short name (svg, math, xlink, xml,
// xmlns), "null" for an element in no namespace, or the namespace itself; HTML
// elements and attributes in no namespace have none. A backslash escapes the
// next character, e.g., a `)` in a label or a `"` in a value, and stays in the
// rendered tree, like the whitespace symbols. Returns null if `label` isn't an
// element line.
function scanDomTreeElement(label) {
  let i = 0;
  const readUntil = (stops) => {
    const start = i;
    while (i < label.length && !stops.includes(label[i])) {
      i += label[i] === "\\" ? 2 : 1;
    }
    i = Math.min(i, label.length);
    return label.slice(start, i);
  };
  const readLabel = () => {
    if (label[i] !== "(") {
      return null;
    }
    const start = i++;
    const ns = readUntil(")");
    if (ns && label.startsWith(") ", i)) {
      i += 2;
      return ns;
    }
    i = start;
    return null;
  };

  const ns = readLabel();
  const name = readUntil(" ");
  if (!name || name.startsWith("#") || name.startsWith("(")) {
    return null;
  }
  const attributes = [];
  while (i < label.length) {
    const start = i;
    i++;
    const attributeNs = readLabel();
    const attributeName = readUntil("= ");
    if (label[start] !== " " || !attributeName || !label.startsWith('="', i)) {
      return { ns, name, attributes, rest: label.slice(start) };
    }
    i += 2;
    const value = readUntil('"');
    if (label[i] !== '"') {
      return { ns, name, attributes, rest: label.slice(start) };
    }
    i++;
    attributes.push({ ns: attributeNs, name: attributeName, value });
  }
  return { ns, name, attributes, rest: "" };
}

function domTreeNamespace(label) {
  return `<span class="ns">(${escapeHTML(label)})</span> `;
}

// Returns [nodeType, inner HTML] for one tree line's label.
function domTreeItem(label, warn) {
  let match;

  if ((match = /^#text:(?: (.*))?$/.exec(label))) {
    return [3, `<code>#text</code>: <span>${escapeHTML(match[1] ?? "")}</span>`];
  }

  if ((match = /^#cdata-section:(?: (.*))?$/.exec(label))) {
    return [4, `<code>#cdata-section</code>: <span>${escapeHTML(match[1] ?? "")}</span>`];
  }

  if ((match = /^#comment:(?: (.*))?$/.exec(label))) {
    return [8, `<code>#comment</code>: <span>${escapeHTML(match[1] ?? "")}</span>`];
  }

  if ((match = /^#processing-instruction (\S+):(?: (.*))?$/.exec(label))) {
    return [7, `<code>#processing-instruction</code>: <span>${escapeHTML(`${match[1]} ${match[2] ?? ""}`)}</span>`];
  }

  if ((match = /^DOCTYPE: (.*)$/.exec(label))) {
    return [10, `DOCTYPE: <code>${escapeHTML(match[1])}</code>`];
  }

  if ((match = /^(#document-fragment|#shadow-root)(?: (\(.*\)))?$/.exec(label))) {
    return [11, `<code>${match[1]}</code>${match[2] ? ` ${escapeHTML(match[2])}` : ""}`];
  }

  const element = scanDomTreeElement(label);

  if (element) {
    if (!element.ns && (element.name === "svg" || element.name === "math")) {
      warn(`"${label}" is an HTML element; did you mean "(${element.name}) ${element.name}"?`);
    }
    let html = (element.ns ? domTreeNamespace(element.ns) : "") + `<code>${escapeHTML(element.name)}</code>`;

    for (const attribute of element.attributes) {
      html +=
        ` <span class="t2">${attribute.ns ? domTreeNamespace(attribute.ns) : ""}` +
        `<code class="attribute name">${escapeHTML(attribute.name)}</code>="` +
        `<code class="attribute value">${escapeHTML(attribute.value)}</code>"</span>`;
    }

    if (element.rest) {
      warn(`can't parse the attributes in "${label}"`);
      html += escapeHTML(element.rest);
    }

    return [1, html];
  }

  warn(`can't parse "${label}"`);
  return [1, escapeHTML(label)];
}

export function renderDomTree(content, warn) {
  const [rootLine, ...lines] = content.replace(/\n$/, "").split("\n");
  const root = { children: [] };
  const stack = [root];

  for (const line of lines) {
    const match = /^((?:│   | {4})*)(?:├── |└── )(.*)$/.exec(line);

    if (!match) {
      warn(`can't parse the line "${line}"`);
      continue;
    }

    const depth = match[1].length / 4 + 1;

    if (depth > stack.length) {
      warn(`unexpected indentation in "${line}"`);
      continue;
    }

    const [type, html] = domTreeItem(match[2], warn);
    const node = { type, html, children: [] };
    stack.length = depth;
    stack[depth - 1].children.push(node);
    stack.push(node);
  }

  const rootMatch = /^(#document(?:-fragment)?)(?: (\(.*\)))?$/.exec(rootLine);

  const list = (nodes) =>
    `<ul>${nodes
      .map((node) => `<li class="t${node.type}">${node.html}${node.children.length ? list(node.children) : ""}</li>`)
      .join("")}</ul>`;

  const rootHTML = rootMatch
    ? `<code>${rootMatch[1]}</code>${rootMatch[2] ? ` ${escapeHTML(rootMatch[2])}` : ""}`
    : escapeHTML(rootLine);

  return (
    `<div class="dom-tree"><p class="domTreeRoot">${rootHTML}</p>` +
    list(root.children).replace(/^<ul>/, '<ul class="domTree">') +
    "</div>\n"
  );
}
