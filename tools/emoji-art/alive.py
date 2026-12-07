# The site comes alive: Mr. Glaz, for the corner of whatever plot the Underground is squatting in tonight.
# A red robe, the hood over his face, one white eye (his left, so the viewer's right). Purple border: the Underground.
# Run: python3 tools/emoji-art/alive.py (writes to tools/emoji-art/out/).
import os, math
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
COL = {'ug': (150, 90, 210, 255)}
P.update({'rr': (196, 32, 40), 'rd': (120, 14, 22), 'rl': (236, 70, 64), 'hv': (10, 6, 10), '1': (255, 255, 255), 'gw': (200, 200, 220)})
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

c = C('ug')
c.poly([(16, 3), (27, 14), (29, 29), (3, 29), (5, 14)], 'rr')            # the robe and hood
c.poly([(16, 3), (27, 14), (29, 29), (20, 29), (22, 14)], 'rd')          # its shadowed side
c.poly([(16, 3), (11, 8), (9, 13)], 'rl')                                # light on the hood
c.ellipse(16, 15, 7, 7.5, 'hv')                                          # the dark under the hood
c.r(10, 21, 22, 29, 'rd'); c.line(16, 21, 16, 29, 'hv')                  # the robe's front, closed
c.r(18, 13, 20, 14, '1'); c.p(19, 12, 'gw'); c.p(19, 15, 'gw')           # one white eye, his left
I['glaz'] = c
for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
cv = I['glaz'].im.resize((256, 256), Image.NEAREST); cv.save('/tmp/glaz.png')
print('drew', list(I))
