# December 2nd, 2026 Patch: the Key to the City and the Amnesty dove.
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
def add(name, c, group): I[name] = c; GROUP[name] = group

# the Key to the City: a big ornate gold key with a red ribbon
c = C('city')
c.ring(10, 10, 4, 7, 'g'); c.ring(10, 10, 4, 4.8, 'G'); c.circle(10, 10, 2, 'x')
c.line(14, 14, 26, 26, 'g', 3); c.line(15, 13, 27, 25, 'Y')
c.r(20, 24, 22, 28, 'g'); c.r(24, 22, 28, 24, 'g'); c.r(22, 25, 23, 27, 'G')
c.poly([(3, 18), (8, 15), (9, 22), (5, 27)], 'x'); c.poly([(8, 15), (13, 17), (12, 23), (9, 22)], 'R')
add('key_city', c, 'city')
# a white dove with an olive branch (Amnesty)
c = C('under')
c.ellipse(15, 17, 9, 6, 'h', 't'); c.circle(23, 12, 4, 'h'); c.p(24, 11, 'K')
c.poly([(26, 12), (30, 13), (26, 14)], '4')
c.poly([(8, 15), (14, 4), (19, 14)], 'h'); c.poly([(10, 15), (14, 6), (17, 14)], 't')
c.poly([(6, 18), (1, 15), (2, 21), (7, 21)], 'h')
c.line(28, 14, 30, 20, 'A'); c.p(29, 16, 'a'); c.p(30, 18, 'a'); c.p(28, 19, 'a')
add('dove', c, 'under')

# your data: an open folder with papers
c = C('general')
c.poly([(3, 8), (12, 8), (14, 11), (28, 11), (28, 26), (3, 26)], 'G'); c.r(3, 8, 12, 9, 'Y')
c.r(7, 6, 25, 20, 'h'); c.r(7, 6, 25, 6, '1'); c.r(24, 6, 25, 20, 't')
for y in (9, 12, 15): c.r(10, y, 21, y, 'S')
c.poly([(2, 14), (29, 14), (27, 27), (4, 27)], 'g'); c.r(2, 14, 29, 15, 'Y'); c.r(4, 26, 27, 27, 'G')
add('folder', c, 'general')

for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
sheet = Image.new('RGBA', (len(I) * 140 + 10, 150), (49, 51, 56, 255))
for i, (k, cv) in enumerate(I.items()):
    t = cv.im.resize((128, 128), Image.NEAREST); sheet.paste(t, (8 + i * 140, 8), t)
sheet.save(os.path.join(OUT, 'preview-december-2.png'))
print('wrote', len(I))
