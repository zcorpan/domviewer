// Fixtures for the `dom-tree` serializer. `markup` is parsed with
// Document.parseHTMLUnsafe() (or DOMParser with `type`); `build` returns
// [root, closedRoots]. `expected` is the output, or {label: output} when
// browsers implement different versions of the parser.

const html = body => `#document
└── html
    ├── head
    └── body
${body}`;

export const domTreeFixtures = [
  {
    name: 'declarative shadow root (book)',
    markup: '<div><template shadowrootmode="open"><p>Hi</p></template><span>light</span></div>',
    expected: html(`        └── div
            ├── #shadow-root (open)
            │   └── p
            │       └── #text: Hi
            └── span
                └── #text: light
`),
  },
  {
    name: 'second declarative shadow root is a template (book)',
    markup: '<div><template shadowrootmode="open">A</template><template shadowrootmode="open">B</template></div>',
    expected: html(`        └── div
            ├── #shadow-root (open)
            │   └── #text: A
            └── template shadowrootmode="open"
                └── #document-fragment (template contents)
                    └── #text: B
`),
  },
  {
    name: 'processing instruction (book)',
    build() {
      const doc = new DOMParser().parseFromString('', 'text/html');
      doc.insertBefore(doc.createProcessingInstruction('php', 'echo 1 '), doc.documentElement);
      return [doc];
    },
    expected: `#document
├── #processing-instruction php: echo 1\x20
└── html
    ├── head
    └── body
`,
  },
  {
    name: '<select><div>',
    markup: '<select><div>x</div></select>',
    expected: {
      'current spec (customizable select)': html(`        └── select
            └── div
                └── #text: x
`),
      'before customizable select': html(`        └── select
            └── #text: x
`),
    },
  },
  {
    name: 'foster parenting',
    markup: '<table>a<tr><td>b</table>',
    expected: html(`        ├── #text: a
        └── table
            └── tbody
                └── tr
                    └── td
                        └── #text: b
`),
  },
  {
    name: 'template',
    markup: '<template><p>x</p></template>',
    expected: `#document
└── html
    ├── head
    │   └── template
    │       └── #document-fragment (template contents)
    │           └── p
    │               └── #text: x
    └── body
`,
  },
  {
    name: 'SVG and MathML',
    markup: '<svg viewBox="0 0 1 1"><foreignObject><p>x</p></foreignObject><a xlink:href="#"/></svg><math><mi>x</mi></math>',
    expected: html(`        ├── (SVG) svg viewBox="0 0 1 1"
        │   ├── (SVG) foreignObject
        │   │   └── p
        │   │       └── #text: x
        │   └── (SVG) a (XLink) href="#"
        └── (MathML) math
            └── (MathML) mi
                └── #text: x
`),
  },
  {
    name: 'XML document with a PI and CDATA',
    type: 'application/xml',
    markup: '<?xml version="1.0"?><?xml-stylesheet href="a.css"?><root><![CDATA[x<y]]><!--c--></root>',
    expected: `#document
├── #processing-instruction xml-stylesheet: href="a.css"
└── root
    ├── #cdata-section: x<y
    └── #comment: c
`,
  },
  {
    name: 'DOCTYPE and comment',
    markup: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><!--c-->',
    expected: `#document
├── DOCTYPE: html
├── #comment: c
└── html
    ├── head
    └── body
`,
  },
  {
    name: 'meta content is not template contents',
    markup: '<meta content="x">',
    expected: `#document
└── html
    ├── head
    │   └── meta content="x"
    └── body
`,
  },
  {
    name: 'text whitespace is collapsed and long text truncated',
    markup: `<p>  a\n\tb  </p><p>${'x'.repeat(100)}</p>`,
    expected: html(`        ├── p
        │   └── #text:  a b\x20
        └── p
            └── #text: ${'x'.repeat(77)}...
`),
  },
  {
    name: 'closed shadow root captured from attachShadow()',
    build() {
      const doc = new DOMParser().parseFromString('<div></div>', 'text/html');
      const host = doc.querySelector('div');
      const root = host.attachShadow({ mode: 'closed' });
      root.append('x');
      return [doc, new WeakMap([[host, root]])];
    },
    expected: html(`        └── div
            └── #shadow-root (closed)
                └── #text: x
`),
  },
];

export const richTreeFixtures = [
  {
    name: 'DOCTYPE identifiers',
    markup: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">',
    expected: `#document
  DOCTYPE: html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"
  html
    head
    body
`,
  },
  {
    name: 'quirks mode and visible whitespace',
    // Unclosed, so WebKit's fast path (which ignores quirks mode) bails.
    markup: '<p> a\n\u00A0',
    expected: `#document (quirks mode)
  html
    head
    body
      p
        #text: ·a⏎⍽
`,
  },
  {
    name: 'SVG with an XLink attribute',
    markup: '<!DOCTYPE html><svg><a xlink:href="#"/></svg>',
    expected: `#document
  DOCTYPE: html
  html
    head
    body
      (SVG) svg
        (SVG) a (XLink) xlink:href="#"
`,
  },
  {
    name: 'XML namespaces and prefixes',
    type: 'application/xml',
    markup: '<r xmlns:x="urn:x" x:a="1"><x:c/><?pi data?></r>',
    expected: `#document (application/xml)
  (no namespace) r (XMLNS) xmlns:x="urn:x" {urn:x} x:a="1"
    {urn:x} x:c
    #processing-instruction pi: data
`,
  },
  {
    name: 'shadow root flags',
    markup: '<!DOCTYPE html><div><template shadowrootmode="open" shadowrootdelegatesfocus shadowrootclonable></template></div>',
    expected: `#document
  DOCTYPE: html
  html
    head
    body
      div
        #shadow-root (open, delegatesFocus, clonable)
`,
  },
];
