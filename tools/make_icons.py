"""Generate PNG icons (no dependencies). Run: python3 tools/make_icons.py"""
import struct, zlib, os, math

BG = (79, 70, 229)
FG = (255, 255, 255)
OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def make(size, scale, rounded):
    pts = [(0.30, 0.52), (0.44, 0.66), (0.72, 0.36)]
    c = size / 2
    pts = [(c + (x - .5) * size * scale, c + (y - .5) * size * scale) for x, y in pts]
    w = size * 0.075 * scale
    r = size * 0.22 if rounded else 0
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            px, py = x + .5, y + .5
            # rounded-square mask
            alpha = 255
            if r:
                cx = min(max(px, r), size - r); cy = min(max(py, r), size - r)
                d = math.hypot(px - cx, py - cy)
                alpha = int(max(0, min(1, r - d + .5)) * 255)
            d = min(seg_dist(px, py, *pts[0], *pts[1]), seg_dist(px, py, *pts[1], *pts[2]))
            k = max(0, min(1, w - d + .5))
            col = [round(BG[i] * (1 - k) + FG[i] * k) for i in range(3)]
            row += bytes(col + [alpha])
        rows.append(bytes(row))
    raw = b''.join(rows)

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


os.makedirs(OUT, exist_ok=True)
for name, size, scale, rounded in [('icon-192.png', 192, 1, True), ('icon-512.png', 512, 1, True),
                                   ('maskable-512.png', 512, 0.7, False)]:
    with open(os.path.join(OUT, name), 'wb') as f:
        f.write(make(size, scale, rounded))
    print('wrote', name)
