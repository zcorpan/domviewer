# DOM viewer

Write markup and see the DOM tree the browser builds from it. A modern take on Hixie's [Live DOM Viewer](https://software.hixie.ch/utilities/js/live-dom-viewer/), written from scratch.

Live at https://zcorpan.github.io/domviewer/.

## Modes

- **HTML document, live**: the markup is written into an iframe with `document.open()` and `document.write()`, so scripts run and the document can be in quirks mode. (A `srcdoc` iframe is never in quirks mode.) The tree follows changes through a `MutationObserver`. The iframe's URL is the viewer's, so relative URLs resolve next to the viewer.
- **HTML via `parseHTMLUnsafe()`**: `Document.parseHTMLUnsafe()`, which attaches declarative shadow roots but doesn't run scripts. Falls back to `DOMParser` (and says so) where it isn't supported.
- **XML document, live**: the markup is loaded into an iframe from a blob URL with the chosen type (`application/xhtml+xml`, `application/xml` or `image/svg+xml`), so scripts run. Well-formedness errors are shown. Relative URLs don't resolve, because the document's URL is a `blob:` URL.
- **XML via `DOMParser`**: the same three types, without scripts. Parse errors are shown.

Scripts in live modes can call `w(...)` to write to the log. Uncaught errors and unhandled rejections are logged too.

The DOM tree is shown as [*Idiosyncrasies of the HTML parser*](https://htmlparser.info/) renders the [`dom-tree` format](#the-dom-tree-format), in the structure and colors of the HTML standard's `<ul class="domTree">` examples: what you copy as `dom-tree` is what you see. What the format can't show is in tooltips: DOCTYPE identifiers, shadow root flags other than the mode, prefixes (e.g., `x:c`), and the whole data of text that is cut. Shadow roots created with `attachShadow()` in live modes are shown even when closed; closed declarative shadow roots can't be reached from script, so they aren't.

The tree can be copied as:

- **dom-tree**: the fence format used by [*Idiosyncrasies of the HTML parser*](https://htmlparser.info/), see [The `dom-tree` format](#the-dom-tree-format).
- **ASCII dom-tree**: the same, in the [ASCII form](#the-ascii-form) that Bikeshed accepts.
- **html5lib-tests**: a [tree construction test](https://github.com/web-platform-tests/wpt/blob/master/html/syntax/parsing/resources/README.md) with the markup, an empty `#errors`, and `#script-on` (live) or `#script-off` (`parseHTMLUnsafe()`). Shadow roots, which the format doesn't cover, come out as `shadowroot`, like `content` for template contents. Not available for XML.
- **HTML**: the markup of the tree view, without the tooltips, as the book renders a `dom-tree` fence: a `div.dom-tree` with the root line in a `p.domTreeRoot`, then the `ul.domTree`.

The rendered view is full width and resizable vertically. Width and height typed into the inputs are kept in the permalink; drag-resizing isn't. **Mobile** gives a 390×844 frame, resizable in both directions, and keeps its size (dragged or typed) in the permalink. Turning on mobile mode adds a viewport `meta` to the markup if it's still the default. A new session starts in mobile mode when the browser looks like a phone (coarse pointer, or `navigator.userAgentData.mobile`).

The **Permalink** link holds the markup, mode and size in the URL fragment (`#mode=…&mobile&w=…&h=…&src=…`, or `z=…` with deflate-compressed markup when that's shorter). Typing doesn't change the URL bar. **Reset** applies the state in the current URL, or a blank session if it has none. **Copy data: URL** copies the markup as a `data:` URL.

## The `dom-tree` format

Plain text, one node per line, with the tree drawn with `├── `, `│   ` and `└── `:

```dom-tree
#document (quirks mode)
└── html
    ├── head
    └── body
        ├── p class="note"
        │   ├── #text: Hello world
        │   └── #comment: x
        ├── #text: ⏎␣␣
        ├── template
        │   └── #document-fragment (template contents)
        │       └── b
        └── (svg) svg viewBox="0 0 1 1"
            └── (svg) a (xlink) href="#"
```

- **Document:** `#document`, with `(quirks mode)` when the document is in quirks mode, and the content type when it isn't `text/html`, e.g., `#document (application/xml)`.
- **Doctype:** `DOCTYPE: html`, the name only.
- **Element:** the local name, then each attribute as `name="value"`. A namespace label in parentheses goes before the name: `(svg)`, `(math)`, `(xlink)`, `(xml)` or `(xmlns)` for those namespaces, `(null)` for an element in no namespace, and the namespace itself for others, e.g., `(urn:x) c`. HTML elements and attributes in no namespace have none. Prefixes are dropped. Names, labels and values are written like text (below), with whitespace and control symbols, and a backslash before what would otherwise end them: `\"`, `\=`, `\(` or `\)` in a name (the HTML parser allows all of those, e.g., `<p a"b=c>`), `\)` in a label, and `\"` in a value.
- **Text:** `#text: ` and the data on one line. Every [ASCII whitespace](https://infra.spec.whatwg.org/#ascii-whitespace) character is shown with a symbol (`␣` space, `⏎` newline, `␉` tab, `␌` form feed, `␍` carriage return), except a single space between two other characters, so `<p> Hello  world </p>` gives `#text: ␣Hello␣␣world␣` and text that is only whitespace is all symbols (`#text: ⏎␣␣`). Other C0 controls and DEL are shown as their [Control Pictures](https://www.unicode.org/charts/PDF/U2400.pdf) (`␀`, `␁`, …, `␟`, `␡`). This keeps whitespace and controls visible, and safe from editors that strip trailing spaces. A backslash escapes a literal symbol or backslash (`\␣`, `\\`), so a bare symbol always stands for whitespace or a control. Data longer than 80 characters is cut to 77 and `[…]`; a literal `[…]` or `[...]` in the data is escaped as `\[…]` or `\[...]`, so a bare one always means the data was cut.
- **Comment:** `#comment: data`, on one line like text.
- **Processing instruction:** `#processing-instruction target: data`, the data on one line like text.
- **CDATA section:** `#cdata-section: data`, on one line like text. The book doesn't use this one.
- **Template contents:** `#document-fragment (template contents)`, as the first child of the `template` element (after a shadow root, if any). Another document fragment, e.g., the root when it's from `createDocumentFragment()`, is plain `#document-fragment`.
- **Shadow root:** `#shadow-root (open)` or `#shadow-root (closed)`, as the first child of its host.

### The ASCII form

[Bikeshed](https://speced.github.io/bikeshed/) also accepts the format with ASCII in place of the box-drawing characters and some of the symbols, and `bikeshed source --dom-tree` turns it into the form above:

```dom-tree
#document (quirks mode)
'-- html
    |-- head
    '-- body
        |-- p class="note"
        |   |-- #text: Hello world
        |   '-- #comment: x
        |-- #text: \n\s\s
        |-- template
        |   '-- #document-fragment (template contents)
        |       '-- b
        '-- (svg) svg viewBox="0 0 1 1"
            '-- (svg) a (xlink) href="#"
```

The tree is drawn with `|-- `, `'-- ` and `|   `; `\s`, `\n`, `\t`, `\f`, `\r` and `\0` stand for `␣`, `⏎`, `␉`, `␌`, `␍` and `␀` (other controls keep their symbols); and data that is cut ends in `[...]`. Data is cut at the same place as in the other form, so the two say the same thing.

### What the format leaves out

The format shows any node tree, whether it comes from the HTML parser, the XML parser or DOM APIs, but not everything about it:

- **Document:** only quirks mode and the content type. Limited-quirks mode looks like no-quirks mode, and the URL, encoding and so on aren't shown.
- **Doctype:** only the name, not the public and system identifiers.
- **Elements and attributes:** prefixes, and any state that isn't in the node tree, such as custom element state or a form control's value.
- **Character data:** anything after the first 77 characters of data that is cut.
- **Shadow roots:** only the mode, not `delegatesFocus`, `serializable`, `clonable` or `slotAssignment`. Closed declarative shadow roots can't be reached from script, so they're not in the tree at all.

### Is it unambiguous?

As far as I can tell, yes: the escapes and symbols mean that a tree line can only be read one way. Doctype names and processing instruction targets aren't escaped, since they can't contain whitespace and nothing that follows them on the line could be confused with them.

### Does it round-trip?

There's no parser from the format back to a DOM yet. With one that turns the escapes and symbols back into the characters they stand for, a tree that the DOM viewer serialized should round-trip from the format to a DOM and back to the same text, since the first serialization already dropped what the format can't hold. (A hand-written tree may not: `#text: a␣b` comes back as `#text: a b`.) Going the other way, from a DOM to the format and back, loses what's listed above.

## Test files

These resolve next to the viewer, e.g. `<img src=image.png srcset="image@2x.png 2x, image@3x.png 3x">`:

- `image@0.5x.png` (100×80), `image.png` (200×160), `image@2x.png` (400×320), `image@3x.png` (600×480): a wolf in sunglasses. Based on [a photo by Martin Mecnarowski](https://commons.wikimedia.org/wiki/File:Canis_lupus_2_(Martin_Mecnarowski).jpg) ([photomecan.eu](http://www.photomecan.eu/)), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), resized and with sunglasses added. The images are CC BY-SA 3.0 too.

## Development

No build step. Serve the directory and open it:

```sh
python3 -m http.server
```

Tests for the tree serializer, the `dom-tree` output and permalinks are in `test/`. Open http://localhost:8000/test/ in a browser, or run them in headless Chrome:

```sh
python3 test/run.py  # or --chrome PATH, or set $CHROME
```

Fixtures whose output depends on which version of the HTML parser the browser implements (e.g. `<select><div>`) list each accepted output.

## Open items

1. Save and share as gists (a GitHub OAuth app or device flow; needs a small backend or a token the user pastes).
2. Its own domain.
3. A wpt.live-like setup without the tests: serve copies of wpt's `resources/` (testharness.js), `common/` and `media/` next to the viewer, with wpt's license (BSD-3-Clause) and the source commit noted, so markup can use them by path.
4. More test files, and an easy way to set the test image's dimensions and format (e.g. `image.png?width=100&height=50`, which needs a server or a service worker).
5. Upload/download of files, and opening the markup as a standalone page (for testing outside the iframe).
6. Showing which nodes were moved by the parser (foster parenting, adoption agency), as Live DOM Viewer marks misparented nodes.
7. Relative URLs in the live XML mode, e.g. by serving the document from a service worker at a URL next to the viewer.
8. A live HTML mode that uses the network parser rather than `document.write()` (e.g. via a service worker), for the cases where they differ.

## License

The code is MIT, see [LICENSE](LICENSE). The test images are CC BY-SA 3.0, see [Test files](#test-files).
