// Serializes a document in the html5lib-tests tree construction format, see
// https://github.com/web-platform-tests/wpt/blob/master/html/syntax/parsing/resources/README.md
// Shadow roots aren't part of the format; they're shown as `shadowroot`,
// like `content` for template contents.

import { NS, childrenOf } from './tree.js';

const ELEMENT_NS = new Map([[NS.svg, 'svg '], [NS.mathml, 'math ']]);
const ATTR_NS = new Map([[NS.xlink, 'xlink '], [NS.xml, 'xml '], [NS.xmlns, 'xmlns ']]);

function attrName(attr) {
  return (ATTR_NS.get(attr.namespaceURI) ?? '') + attr.localName;
}

// Compares by UTF-16 code unit.
function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function html5libTree(doc, closedRoots) {
  const lines = [];
  const line = (depth, text) => lines.push('| ' + '  '.repeat(depth) + text);
  const walk = (node, depth) => {
    switch (node.nodeType) {
      case 1: {
        line(depth, `<${ELEMENT_NS.get(node.namespaceURI) ?? ''}${node.localName}>`);
        const attrs = [...node.attributes].map(a => [attrName(a), a.value]);
        attrs.sort(([a], [b]) => compare(a, b));
        for (const [name, value] of attrs) line(depth + 1, `${name}="${value}"`);
        const isTemplate = node.namespaceURI === NS.html && node.localName === 'template';
        for (const kid of childrenOf(node, closedRoots)) {
          if (kid.nodeType === 11) {
            line(depth + 1, isTemplate && kid === node.content ? 'content' : 'shadowroot');
            for (const grandkid of kid.childNodes) walk(grandkid, depth + 2);
          } else {
            walk(kid, depth + 1);
          }
        }
        return;
      }
      case 3:
      case 4:
        line(depth, `"${node.data}"`);
        break;
      case 7:
        line(depth, `<?${node.target} ${node.data}?>`);
        break;
      case 8:
        line(depth, `<!-- ${node.data} -->`);
        break;
      case 10:
        line(depth, node.publicId || node.systemId
          ? `<!DOCTYPE ${node.name} "${node.publicId}" "${node.systemId}">`
          : `<!DOCTYPE ${node.name}>`);
        break;
    }
    for (const kid of node.childNodes) walk(kid, depth + 1);
  };
  for (const kid of doc.childNodes) walk(kid, 0);
  return lines.join('\n');
}

// Test files are split into sections at lines that start with "#" and more
// text (blank lines are fine), so such a line in the markup or in the tree
// can't be represented. Returns why, with the 0-based markup line if it's
// there, or null.
export function html5libProblem(markup, doc, closedRoots) {
  const heading = line => /^#.*\S/.test(line);
  const line = markup.split('\n').findIndex(heading);
  if (line !== -1) {
    return { line, message: `line ${line + 1} of the markup starts with "#", which the format reads as a section heading` };
  }
  if (html5libTree(doc, closedRoots).split('\n').some(heading)) {
    return { line: null, message: 'a line of text in the tree starts with "#", which the format reads as a section heading' };
  }
  return null;
}

// A full test: the markup, no known errors, the scripting flag, and the tree.
export function html5libTest(markup, doc, { scripting, closedRoots } = {}) {
  return [
    '#data',
    markup,
    '#errors',
    ...(scripting === undefined ? [] : [scripting ? '#script-on' : '#script-off']),
    '#document',
    html5libTree(doc, closedRoots),
  ].join('\n') + '\n';
}
