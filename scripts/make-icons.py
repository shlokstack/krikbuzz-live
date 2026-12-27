# Draws the app icon (logo A, a ball with a stitched seam) as PNG files, using only Python's
# standard library. It is the same drawing as public/icon.svg, on a 96 x 96 grid, with square
# corners because phones round the icon themselves.
import math, struct, zlib

MAROON, CORAL, SEAM = (140, 28, 60), (255, 155, 125), (51, 16, 29)

def curve(p0, p1, p2, p3, steps=400):
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        yield tuple(u**3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t**3 * p3[k] for k in (0, 1))

def stitches(points, gap=8):
    travelled, last = gap, None
    for p in points:
        if last:
            travelled += math.dist(p, last)
        last = p
        if travelled >= gap:
            travelled = 0
            yield p

SEAM_POINTS = list(curve((34, 72), (50, 58), (58, 42), (62, 24)))
SEAM_POINTS += stitches(curve((29, 66), (44, 52), (51, 39), (55, 21)))
SEAM_POINTS += stitches(curve((41, 76), (57, 62), (66, 46), (69, 30)))

def colour_at(x, y):
    if any((x - px) ** 2 + (y - py) ** 2 <= 2.25 for px, py in SEAM_POINTS):
        return SEAM
    return CORAL if (x - 48) ** 2 + (y - 48) ** 2 <= 28 * 28 else MAROON

def png(size, path, smooth=3):
    step = 96 / size
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            # Nothing is drawn outside the middle, so only that part needs sampling.
            if not 18 < x * step < 78 or not 18 < y * step < 78:
                rows.extend(MAROON)
                continue
            samples = [colour_at((x + (i + 0.5) / smooth) * step, (y + (j + 0.5) / smooth) * step)
                       for i in range(smooth) for j in range(smooth)]
            rows.extend(round(sum(c[k] for c in samples) / len(samples)) for k in range(3))
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b''))

png(192, 'public/icon-192.png')
png(512, 'public/icon-512.png')
