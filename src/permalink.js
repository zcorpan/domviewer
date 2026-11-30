// Permalink state in the URL fragment: `#mode=…&type=…&size=mobile&src=…`, or `z=…`
// (deflate-raw, base64url) instead of `src` when that is shorter.

export const MODES = ['html', 'html-parse', 'xml', 'xml-parse'];
export const XML_TYPES = ['application/xhtml+xml', 'application/xml', 'image/svg+xml'];
export const SIZES = ['default', 'mobile'];
export const DEFAULTS = { mode: 'html', type: XML_TYPES[0], size: 'default' };

const COMPRESS_OVER = 200;

function toBase64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function compress(text) {
  return toBase64url(await pipe(new TextEncoder().encode(text),
    new CompressionStream('deflate-raw')));
}

export async function decompress(str) {
  return new TextDecoder().decode(await pipe(fromBase64url(str),
    new DecompressionStream('deflate-raw')));
}

export async function encodeState({ mode, type, size = DEFAULTS.size, src }) {
  const params = new URLSearchParams();
  if (mode !== DEFAULTS.mode) params.set('mode', mode);
  if (mode.startsWith('xml') && type !== DEFAULTS.type) params.set('type', type);
  if (size !== DEFAULTS.size) params.set('size', size);
  params.set('src', src);
  let hash = params.toString();
  if (hash.length > COMPRESS_OVER && typeof CompressionStream === 'function') {
    params.delete('src');
    params.set('z', await compress(src));
    const compressed = params.toString();
    if (compressed.length < hash.length) hash = compressed;
  }
  return '#' + hash;
}

// Returns null if the fragment has no markup.
export async function decodeState(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  let src = params.get('src');
  if (src === null && params.has('z')) src = await decompress(params.get('z'));
  if (src === null) return null;
  const mode = MODES.includes(params.get('mode')) ? params.get('mode') : DEFAULTS.mode;
  const type = XML_TYPES.includes(params.get('type')) ? params.get('type') : DEFAULTS.type;
  const size = SIZES.includes(params.get('size')) ? params.get('size') : DEFAULTS.size;
  return { mode, type, size, src };
}
