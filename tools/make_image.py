"""Writes the `image` test file: a 100x50 PNG (served without an extension)."""
import struct
import sys
import zlib
from pathlib import Path

W, H = 100, 50


def chunk(kind, data):
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))


def pixel(x, y):
    # Green/blue gradient with a 1px dark border, so size and edges are visible.
    if x in (0, W - 1) or y in (0, H - 1):
        return (0x33, 0x33, 0x33)
    return (0x57 + x, 0x80 + y, 0xD3 - x)


rows = b"".join(b"\0" + bytes(c for x in range(W) for c in pixel(x, y)) for y in range(H))
png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(rows, 9))
       + chunk(b"IEND", b""))
out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "image")
out.write_bytes(png)
print(f"wrote {out} ({len(png)} bytes)")
