// Fixtures for the `dom-tree` serializer. `markup` is parsed with
// Document.parseHTMLUnsafe() (or DOMParser with `type`); `build` returns
// [root, closedRoots]. `expected` is the output, or {label: output} when
// browsers implement different versions of the parser.

const html = body => `#document (quirks mode)
└── html
    ├── head
    └── body
${body}`;

export const domTreeFixtures = [
  {
    name: 'whitespace-only text uses symbols; no doctype is quirks mode',
    markup: '<div>\n  <span> </span>\t</div>',
    expected: html(`        └── div
            ├── #text: ⏎␣␣
            ├── span
            │   └── #text: ␣
            └── #text: ␉
`),
  },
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
    expected: `#document (quirks mode)
├── #processing-instruction php: echo 1␣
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
    expected: `#document (quirks mode)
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
    expected: html(`        ├── (svg) svg viewBox="0 0 1 1"
        │   ├── (svg) foreignObject
        │   │   └── p
        │   │       └── #text: x
        │   └── (svg) a (xlink) href="#"
        └── (math) math
            └── (math) mi
                └── #text: x
`),
  },
  {
    name: 'XML document with a PI and CDATA',
    type: 'application/xml',
    markup: '<?xml version="1.0"?><?xml-stylesheet href="a.css"?><root><![CDATA[x<y]]><!--c--></root>',
    expected: `#document (application/xml)
├── #processing-instruction xml-stylesheet: href="a.css"
└── (null) root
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
    expected: `#document (quirks mode)
└── html
    ├── head
    │   └── meta content="x"
    └── body
`,
  },
  {
    name: 'whitespace and controls in text and comments use symbols, except a single space between other characters; long text is cut',
    markup: `<p>  a\n\tb  </p><p>${'x'.repeat(100)}</p><p>a  |  b \u00A0c</p><p>x  └── y │\tz</p><!-- c\nd -->`,
    build() {
      const doc = new DOMParser().parseFromString(this.markup, 'text/html');
      doc.body.append('a\fb\rc\x00d\x1Fe\x7Ff g');
      return [doc];
    },
    expected: html(`        ├── p
        │   └── #text: ␣␣a⏎␉b␣␣
        ├── p
        │   └── #text: ${'x'.repeat(77)}[…]
        ├── p
        │   └── #text: a␣␣|␣␣b \u00A0c
        ├── p
        │   └── #text: x␣␣└── y │␉z
        ├── #comment: ␣c⏎d␣
        └── #text: a␌b␍c␀d␟e␡f g
`),
  },
  {
    name: 'escapes: names, values, literal symbols and backslashes, and literal cut markers',
    markup: `<p a"b=c (d)=1 =e title='x" y="z' data-x="\\ ␣">Wait […] [...] and ...</p><a(b)>x␣\\y</a(b)><p>${'y'.repeat(90)}</p>`,
    expected: html(`        ├── p a\\"b="c" \\(d\\)="1" \\=e="" title="x\\" y=\\"z" data-x="\\\\ \\␣"
        │   └── #text: Wait \\[…] \\[...] and ...
        ├── a\\(b\\)
        │   └── #text: x\\␣\\\\y
        └── p
            └── #text: ${'y'.repeat(77)}[…]
`),
  },
  {
    name: 'cutting doesn\u2019t leave half an escape',
    markup: `<p>${'z'.repeat(76)}\\${'z'.repeat(10)}</p>`,
    expected: html(`        └── p
            └── #text: ${'z'.repeat(76)}[…]
`),
  },
  {
    name: 'namespace label with a space and a parenthesis',
    build() {
      const doc = Document.parseHTMLUnsafe('');
      const x = doc.createElementNS('urn:a b)c', 'x');
      x.setAttributeNS('urn:a b)c', 'q', '1');
      doc.body.append(x);
      return [doc];
    },
    expected: html(`        └── (urn:a b\\)c) x (urn:a b\\)c) q="1"
`),
  },
  {
    name: 'a document fragment that is not template contents',
    build() {
      const doc = Document.parseHTMLUnsafe('');
      const fragment = doc.createDocumentFragment();
      fragment.append(doc.createElement('p'));
      return [fragment];
    },
    expected: `#document-fragment
└── p
`,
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

// Fixtures for the ASCII form of the `dom-tree` serializer.
export const asciiDomTreeFixtures = [
  {
    name: 'the README example',
    build() {
      const doc = Document.parseHTMLUnsafe('<p class=note>Hello world<!--x--></p>\n  <template><b></b></template><svg viewBox="0 0 1 1"><a xlink:href=#></a></svg>');
      return [doc];
    },
    expected: `#document (quirks mode)
'-- html
    |-- head
    '-- body
        |-- p class="note"
        |   |-- #text: Hello world
        |   '-- #comment: x
        |-- #text: \\n\\s\\s
        |-- template
        |   '-- #document-fragment (template contents)
        |       '-- b
        '-- (svg) svg viewBox="0 0 1 1"
            '-- (svg) a (xlink) href="#"
`,
  },
  {
    name: 'whitespace, NULL, other controls, literal cut markers, and cutting where the Unicode form is cut; attribute values have no cut marker',
    build() {
      const doc = Document.parseHTMLUnsafe('<!DOCTYPE html>');
      const p = doc.createElement('p');
      p.setAttribute('title', ' a\tb [...] ');
      p.append(' a b\n\t\f\r\0\x01\x7F [...] […] \\s ␣', doc.createComment(' '.repeat(90)));
      doc.body.append(p);
      return [doc];
    },
    expected: `#document
|-- DOCTYPE: html
'-- html
    |-- head
    '-- body
        '-- p title="\\sa\\tb [...]\\s"
            |-- #text: \\sa b\\n\\t\\f\\r\\0␁␡ \\[...] \\[…] \\\\s \\␣
            '-- #comment: ${'\\s'.repeat(77)}[...]
`,
  },
];

export const richTreeFixtures = [
  {
    name: 'DOCTYPE identifiers',
    markup: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">',
    expected: `#document
  DOCTYPE: html [html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"]
  html
    head
    body
`,
  },
  {
    name: 'quirks mode, and whitespace symbols',
    // Unclosed, so WebKit's fast path (which ignores quirks mode) bails.
    markup: '<p> a<p> \n\t',
    expected: `#document (quirks mode)
  html
    head
    body
      p
        #text: ␣a
      p
        #text: ␣⏎␉
`,
  },
  {
    name: 'SVG with an XLink attribute',
    markup: '<!DOCTYPE html><svg><a xlink:href="#"/></svg><math><mi/></math>',
    expected: `#document
  DOCTYPE: html
  html
    head
    body
      (svg) svg
        (svg) a (xlink) href="#"
      (math) math
        (math) mi
`,
  },
  {
    name: 'XML namespaces and prefixes',
    type: 'application/xml',
    markup: '<r xmlns:x="urn:x" x:a="1" b="2" xml:lang="en"><x:c/><?pi data?><![CDATA[d]]></r>',
    expected: `#document (application/xml)
  (null) r (xmlns) x="urn:x" (urn:x) a="1" b="2" (xml) lang="en" [x:a]
    (urn:x) c [x:c]
    #processing-instruction: pi data
    #cdata-section: d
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
        #shadow-root (open) [open, delegatesFocus, clonable]
`,
  },
];

export const html5libFixtures = [
  {
    name: 'foster parenting',
    markup: '<table>a<tr><td>b</table>',
    expected: `#data
<table>a<tr><td>b</table>
#errors
#script-off
#document
| <html>
|   <head>
|   <body>
|     "a"
|     <table>
|       <tbody>
|         <tr>
|           <td>
|             "b"
`,
  },
  {
    name: 'DOCTYPE ids, template, sorted foreign attributes, trailing newline',
    markup: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><template><p>x</p></template><svg xmlns:xlink="http://www.w3.org/1999/xlink" xml:lang="en" xlink:href="#" viewBox="0 0 1 1"></svg>\n',
    expected: `#data
<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><template><p>x</p></template><svg xmlns:xlink="http://www.w3.org/1999/xlink" xml:lang="en" xlink:href="#" viewBox="0 0 1 1"></svg>

#errors
#script-off
#document
| <!DOCTYPE html "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
| <html>
|   <head>
|     <template>
|       content
|         <p>
|           "x"
|   <body>
|     <svg svg>
|       viewBox="0 0 1 1"
|       xlink href="#"
|       xml lang="en"
|       xmlns xlink="http://www.w3.org/1999/xlink"
|     "
"
`,
  },
  {
    name: 'declarative shadow root',
    markup: '<div><template shadowrootmode="open"><p>Hi</p></template><!--c--></div>',
    expected: `#data
<div><template shadowrootmode="open"><p>Hi</p></template><!--c--></div>
#errors
#script-off
#document
| <html>
|   <head>
|   <body>
|     <div>
|       shadowroot
|         <p>
|           "Hi"
|       <!-- c -->
`,
  },
  {
    name: 'processing instruction',
    markup: '',
    build() {
      const doc = new DOMParser().parseFromString('', 'text/html');
      doc.insertBefore(doc.createProcessingInstruction('php', 'echo 1 '), doc.documentElement);
      return [doc];
    },
    expected: `#data

#errors
#script-off
#document
| <?php echo 1 ?>
| <html>
|   <head>
|   <body>
`,
  },
];
