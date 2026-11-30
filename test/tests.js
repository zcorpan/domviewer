import { domTree, richTree } from '../src/tree.js';
import { encodeState, decodeState } from '../src/permalink.js';
import { domTreeFixtures, richTreeFixtures } from './fixtures.js';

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
    { mode: 'html', type: 'application/xhtml+xml', src: '<p>a & b #c</p>' },
    { mode: 'xml-parse', type: 'image/svg+xml', src: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    { mode: 'html-parse', type: 'application/xhtml+xml', src: '<p>å\u{1F600}</p>\n'.repeat(100) },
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
check('tree view', richTreeFixtures, richTree);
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
