import { domTree, richTree, buildTree, buildView } from '../src/tree.js';
import { renderDomTree } from './book-dom-tree.js';
import { html5libTest, html5libProblem } from '../src/html5lib.js';
import { encodeState, decodeState } from '../src/permalink.js';
import { domTreeFixtures, asciiDomTreeFixtures, richTreeFixtures, html5libFixtures } from './fixtures.js';

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
}

function parse(fixture) {
  if (fixture.build) return fixture.build();
  if (fixture.type) return [new DOMParser().parseFromString(fixture.markup, fixture.type)];
  if (typeof Document.parseHTMLUnsafe !== 'function') {
    throw new Error('Document.parseHTMLUnsafe() is not supported');
  }
  return [Document.parseHTMLUnsafe(fixture.markup)];
}

function check(prefix, fixtures, serialize) {
  for (const fixture of fixtures) {
    const name = `${prefix}: ${fixture.name}`;
    let actual;
    try {
      actual = serialize(...parse(fixture));
    } catch (e) {
      record(name, false, String(e));
      continue;
    }
    const expected = typeof fixture.expected === 'string'
      ? { '': fixture.expected } : fixture.expected;
    const match = Object.entries(expected).find(([, tree]) => tree === actual);
    if (match) record(match[0] ? `${name} (${match[0]})` : name, true);
    else record(name, false, `expected:\n${Object.values(expected).join('\nor:\n')}\nactual:\n${actual}`);
  }
}

async function checkPermalinks() {
  const cases = [
    { mode: 'html', type: 'application/xhtml+xml', mobile: false, width: null, height: null, src: '<p>a & b #c</p>' },
    { mode: 'xml-parse', type: 'image/svg+xml', mobile: true, width: 390, height: 844, src: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    { mode: 'html-parse', type: 'application/xhtml+xml', mobile: false, width: 800, height: null, src: '<p>å\u{1F600}</p>\n'.repeat(100) },
  ];
  for (const state of cases) {
    const name = `permalink: ${state.mode}, ${state.src.length} chars`;
    try {
      const hash = await encodeState(state);
      const back = await decodeState(hash);
      const ok = JSON.stringify(back) === JSON.stringify(state);
      const compressed = hash.includes('z=');
      record(name, ok && compressed === state.src.length > 200,
        ok ? `compressed: ${compressed}` : `got ${JSON.stringify(back)} from ${hash}`);
    } catch (e) {
      record(name, false, String(e));
    }
  }
}

check('dom-tree', domTreeFixtures, domTree);
check('ASCII dom-tree', asciiDomTreeFixtures, (root, closedRoots) => domTree(root, closedRoots, { ascii: true }));

// Bikeshed's normalization of the ASCII form to the Unicode one
// (bikeshed/datablocks/domtree.py), for lines as the serializer writes them.
function bikeshedNormalize(text) {
  const escapes = { s: '␣', n: '⏎', t: '␉', f: '␌', r: '␍', 0: '␀' };
  const unescape = (str, ellipsis) => {
    let out = '';
    for (let i = 0; i < str.length;) {
      if (str[i] === '\\' && i + 1 < str.length) { out += escapes[str[i + 1]] ?? str.slice(i, i + 2); i += 2; }
      else if (ellipsis && str.startsWith('[...]', i)) { out += '[…]'; i += 5; }
      else out += str[i++];
    }
    return out;
  };
  return text.replace(/^((?:\|   |    )*)(\|-- |'-- )?(.*)$/gm, (_, indent, branch, label) => {
    const data = /^(#text: |#comment: |#cdata-section: |#processing-instruction \S+: )(.*)$/.exec(label);
    return indent.replaceAll('|', '│') + ({ '|-- ': '├── ', "'-- ": '└── ' }[branch] ?? '') +
      (data ? data[1] + unescape(data[2], true) : unescape(label, false));
  });
}
for (const fixture of [...domTreeFixtures, ...asciiDomTreeFixtures, ...richTreeFixtures]) {
  const name = `ASCII dom-tree: Bikeshed normalizes it to the Unicode form: ${fixture.name}`;
  try {
    const [root, closedRoots] = parse(fixture);
    const unicode = domTree(root, closedRoots);
    const ascii = bikeshedNormalize(domTree(root, closedRoots, { ascii: true }));
    record(name, ascii === unicode, `expected:\n${unicode}\nactual:\n${ascii}`);
  } catch (e) {
    record(name, false, String(e));
  }
}
check('tree view', richTreeFixtures, richTree);
for (const fixture of html5libFixtures) {
  check('html5lib-tests', [fixture], (doc, closedRoots) =>
    html5libTest(fixture.markup, doc, { scripting: false, closedRoots }));
}
for (const [markup, expectProblem] of [
  ['<pre>\n\nfoo</pre>\n', false],
  ['<p>\n#errors', true],
  ['<p>\n#', true],
  ['<p>\n#\n</p>', false],
  ['<script>w("a\\n#b")</script><pre>x\n</pre>', false],
]) {
  const doc = Document.parseHTMLUnsafe(markup);
  const problem = html5libProblem(markup, doc);
  record(`html5lib-tests: ${JSON.stringify(markup)} ${expectProblem ? 'can\u2019t' : 'can'} be represented`,
    Boolean(problem) === expectProblem, String(problem?.message));
}
{
  const doc = Document.parseHTMLUnsafe('<pre>a</pre>');
  doc.querySelector('pre').append('\n#b');
  record('html5lib-tests: a tree line starting with "#" can\u2019t be represented',
    Boolean(html5libProblem('', doc)), 'no problem found');
}
// The tree view is what the book renders from the `dom-tree` serialization,
// apart from the tooltips.
for (const fixture of [...domTreeFixtures, ...richTreeFixtures]) {
  const name = `tree view: as the book renders the dom-tree: ${fixture.name}`;
  try {
    const [root, closedRoots] = parse(fixture);
    const ours = buildView(root, document, closedRoots, { titles: false });
    const warnings = [];
    const theirs = document.createElement('div');
    theirs.innerHTML = renderDomTree(domTree(root, closedRoots), w => warnings.push(w));
    record(name, !warnings.length && ours.isEqualNode(theirs.firstChild),
      `${warnings.join('\n')}\nexpected:\n${theirs.innerHTML}\nactual:\n${ours.outerHTML}`);
  } catch (e) {
    record(name, false, String(e));
  }
}
await checkPermalinks();

const failed = results.filter(r => !r.ok);
const out = document.getElementById('results');
for (const r of results) {
  const li = document.createElement('li');
  li.className = r.ok ? 'pass' : 'fail';
  li.textContent = `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok || !r.detail ? '' : '\n' + r.detail}`;
  out.append(li);
}
const summary = document.getElementById('summary');
summary.textContent = `${results.length - failed.length} passed, ${failed.length} failed`;
document.body.dataset.status = failed.length ? 'fail' : 'pass';
document.body.dataset.done = '';
