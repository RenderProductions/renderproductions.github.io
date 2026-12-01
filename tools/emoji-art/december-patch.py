# December 1st, 2026 Patch: the Fishing Net, Fih, and the phone for Fih's call.
# still used with no pixel version. Grouped by area, each with its section's border colour. Puzzle pieces (the
# coloured squares and dots) have no frame, so a row of them still reads as a grid.
# Run: python3 tools/emoji-art/the-rest.py (writes to tools/emoji-art/out/, plus preview sheets).
import os, math
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
COL = {'general': (88, 101, 242, 255), 'wallet': (46, 204, 113, 255), 'market': (52, 152, 219, 255), 'work': (230, 126, 34, 255),
       'social': (255, 158, 203, 255), 'casino': (235, 69, 158, 255), 'farm': (124, 179, 66, 255), 'city': (26, 188, 156, 255),
       'under': (142, 68, 173, 255), 'docks': (59, 167, 242, 255), 'reserve': (212, 160, 23, 255)}
P.update({'q': (255, 230, 0), 'Q': (160, 140, 0), 'v': (36, 52, 92), 'V': (60, 84, 140), 'm': (90, 96, 110), 'f': (232, 182, 132), 'F': (176, 126, 92),
          'j': (110, 190, 255), 'J': (60, 120, 200), 'z': (30, 32, 38), 'Z': (60, 62, 70), 'a': (46, 204, 113), 'A': (24, 130, 70), 'i': (255, 250, 220),
          'u': (170, 120, 230), 'I': (110, 70, 170), 'O': (24, 24, 30), 'L': (190, 236, 255), 'D': (120, 190, 230), 'H': (80, 200, 140), 'X': (30, 130, 90),
          '1': (255, 255, 255), '2': (60, 160, 230), '3': (30, 90, 170), '4': (255, 120, 40), '5': (200, 80, 20), '6': (180, 230, 120), '7': (90, 150, 50),
          '8': (205, 127, 50), '9': (140, 82, 30), '0': (192, 198, 208), '!': (130, 136, 150), '@': (230, 230, 240), '#': (160, 210, 240)})

class C:
    def __init__(s, border='general', bare=False):
        global BORDER
        BORDER = COL[border]
        s.im = Image.new('RGBA', (32, 32), (0, 0, 0, 0)) if bare else frame()
    def p(s, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < 32 and 0 <= y < 32 and c: s.im.putpixel((x, y), P[c] + (255,))
    def r(s, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1): s.p(x, y, c)
    def circle(s, cx, cy, rad, c, c2=None, c3=None):
        for y in range(32):
            for x in range(32):
                d = math.hypot(x - cx, y - cy)
                if d <= rad:
                    s.p(x, y, c2 if c2 and (x - cx) + (y - cy) > rad * 0.6 else (c3 if c3 and (x - cx) + (y - cy) < -rad * 0.7 else c))
    def ring(s, cx, cy, r0, r1, c):
        for y in range(32):
            for x in range(32):
                if r0 <= math.hypot(x - cx, y - cy) <= r1: s.p(x, y, c)
    def ellipse(s, cx, cy, rx, ry, c, c2=None):
        for y in range(32):
            for x in range(32):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1: s.p(x, y, c2 if c2 and (x - cx) / rx + (y - cy) / ry > 0.6 else c)
    def line(s, x0, y0, x1, y1, c, w=1):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) * 2 + 1
        for i in range(n + 1):
            t = i / n; x = x0 + (x1 - x0) * t; y = y0 + (y1 - y0) * t
            for dx in range(w):
                for dy in range(w): s.p(x + dx, y + dy, c)
    def poly(s, pts, c):
        ys = [p[1] for p in pts]
        for y in range(int(min(ys)), int(max(ys)) + 1):
            xs = []
            for i in range(len(pts)):
                (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
                if (y0 <= y < y1) or (y1 <= y < y0): xs.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
            xs.sort()
            for a, b in zip(xs[::2], xs[1::2]):
                for x in range(int(math.ceil(a)), int(math.floor(b)) + 1): s.p(x, y, c)
    def rows(s, x0, y0, rows):
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch not in '. ': s.p(x0 + i, y0 + j, ch)

I = {}; GROUP = {}

P.update({"k": (255, 158, 203)})
I = {}; GROUP = {}
def add(name, c, group): I[name] = c; GROUP[name] = group
# the Fishing Net: a bundled net with orange floats and a rope tie
c = C('docks')
c.ellipse(16, 18, 12, 10, 'S')
for y in range(8, 29):
    for x in range(4, 29):
        if ((x - 16) / 12) ** 2 + ((y - 18) / 10) ** 2 <= 1 and ((x + y) % 4 == 0 or (x - y) % 4 == 0): c.p(x, y, 'l')
for (x, y) in ((8, 12), (24, 13), (6, 21), (26, 22), (16, 27)): c.circle(x, y, 2.2, '4', '5'); c.p(x - 1, y - 1, 'i')
c.r(14, 6, 18, 9, 'w'); c.r(14, 6, 18, 6, 'l'); c.line(16, 9, 16, 13, 'W')
add('net', c, 'docks')
# Fih: a derpy round fish holding a phone to its face
c = C('docks')
c.ellipse(16, 17, 10, 8, 'q', 'Q'); c.poly([(25, 17), (30, 10), (30, 24)], '4'); c.poly([(12, 9), (18, 6), (20, 10)], '4')
c.circle(12, 14, 3, 'h'); c.circle(13, 14, 1.5, 'K'); c.circle(18, 13, 2.2, 'h'); c.circle(18.5, 13.5, 1, 'K')   # mismatched eyes
c.r(10, 20, 14, 21, 'R'); c.p(15, 20, 'R')
c.r(1, 12, 8, 27, 'h'); c.r(2, 13, 7, 26, 'z'); c.r(3, 15, 6, 23, 'a'); c.r(3, 15, 6, 15, 'n'); c.r(4, 25, 5, 25, 'Z')   # the phone, screen lit green
c.r(8, 19, 11, 23, '5'); c.p(9, 18, '5')                                # a fin holding it... sort of
for (x0, y0, x1, y1) in ((2, 10, 1, 8), (6, 10, 7, 7), (9, 28, 10, 29)): c.line(x0, y0, x1, y1, 'a')
add('fish_fih', c, 'docks')
# the phone: a green handset with ring lines
c = C('general')
c.poly([(7, 8), (12, 6), (15, 11), (12, 14), (17, 19), (20, 16), (25, 19), (23, 24), (17, 25), (11, 20), (7, 14)], 'a')
c.poly([(17, 19), (20, 16), (25, 19), (23, 24)], 'A'); c.poly([(7, 8), (12, 6), (15, 11), (12, 14)], 'A')
for (x0, y0, x1, y1) in ((19, 5, 21, 3), (22, 8, 25, 6), (25, 12, 28, 11)): c.line(x0, y0, x1, y1, 'h')
add('phone', c, 'general')
# a declined call: the red handset, hung up, with a slash
c = C('general')
c.poly([(4, 18), (9, 13), (23, 13), (28, 18), (25, 22), (20, 20), (20, 17), (12, 17), (12, 20), (7, 22)], 'x')
c.poly([(4, 18), (9, 13), (12, 17), (12, 20), (7, 22)], 'R'); c.poly([(28, 18), (23, 13), (20, 17), (20, 20), (25, 22)], 'R')
c.line(5, 5, 26, 27, 'h', 2)
add('phone_off', c, 'general')

for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
sheet = Image.new('RGBA', (len(I) * 140 + 10, 150), (49, 51, 56, 255))
for i, (k, cv) in enumerate(I.items()):
    t = cv.im.resize((128, 128), Image.NEAREST); sheet.paste(t, (8 + i * 140, 8), t)
sheet.save(os.path.join(OUT, 'preview-december-patch.png'))
print('wrote', len(I))
