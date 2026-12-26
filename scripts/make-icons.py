# Draws the app icon (a cricket ball on maroon) as PNG files, using only Python's standard library.
import struct, zlib

def png(size, path):
    rows = bytearray()
    c, r = size / 2, size * 0.32
    for y in range(size):
        rows.append(0)
        for x in range(size):
            dx, dy = x - c, y - c
            colour = (140, 28, 60)
            if dx * dx + dy * dy <= r * r:
                colour = (255, 255, 255) if abs(abs(dx + dy * 0.0) - r * 0.18) < size * 0.012 else (255, 155, 125)
            rows.extend(colour)
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b''))

png(192, 'public/icon-192.png')
png(512, 'public/icon-512.png')
