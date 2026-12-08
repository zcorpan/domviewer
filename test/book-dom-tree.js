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

// Namespace labels, as the DOM viewer shows them: "(svg) a (xlink) href="#""
// is an SVG `a` element with an `href` attribute in the XLink namespace. The
// label is a short name (svg, math, xlink, xml, xmlns), "null" for an element
// in no namespace, or the namespace itself. HTML elements and attributes in no
// namespace have none.
const domTreeName = String.raw`[^\s#"=()]+`;
const domTreeLabel = String.raw`\(([^()\s]+)\) `;
const domTreeElementRegexp = new RegExp(String.raw`^(?:${domTreeLabel})?(${domTreeName})(.*)$`);
const domTreeAttributeRegexp = new RegExp(
  String.raw` (?:${domTreeLabel})?([^\s="()]+)="(.*?)"(?= (?:\([^()\s]+\) )?[^\s="()]+="|$)`, "g");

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

  if ((match = domTreeElementRegexp.exec(label))) {
    if (!match[1] && (match[2] === "svg" || match[2] === "math")) {
      warn(`"${label}" is an HTML element; did you mean "(${match[2]}) ${match[2]}"?`);
    }
    let html = (match[1] ? domTreeNamespace(match[1]) : "") + `<code>${escapeHTML(match[2])}</code>`;
    const rest = match[3];
    let consumed = 0;

    for (const attribute of rest.matchAll(domTreeAttributeRegexp)) {
      if (attribute.index !== consumed) {
        break;
      }

      consumed = attribute.index + attribute[0].length;
      html +=
        ` <span class="t2">${attribute[1] ? domTreeNamespace(attribute[1]) : ""}` +
        `<code class="attribute name">${escapeHTML(attribute[2])}</code>="` +
        `<code class="attribute value">${escapeHTML(attribute[3])}</code>"</span>`;
    }

    if (consumed !== rest.length) {
      warn(`can't parse the attributes in "${label}"`);
      html += escapeHTML(rest.slice(consumed));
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
