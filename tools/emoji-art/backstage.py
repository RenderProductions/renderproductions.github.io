# Backstage (December 12th, 2026): the TV for the Static paint and the masks for the Backstage achievements.
# Run: python3 tools/emoji-art/backstage.py (writes to tools/emoji-art/out/, plus a preview sheet).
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

import random
def add(name, c, group): I[name] = c; GROUP[name] = group
# the TV: an old set with rabbit ears, its screen full of static
c = C('under')
c.line(12, 9, 8, 3, 'S'); c.line(20, 9, 24, 3, 'S'); c.p(8, 3, 't'); c.p(24, 3, 't')
c.r(5, 9, 26, 26, 'E'); c.r(5, 9, 26, 9, 'e'); c.r(5, 26, 26, 26, 'K')
c.r(7, 11, 21, 24, 'K')
rnd = random.Random(404)
for y in range(12, 24):
    for x in range(8, 21): c.p(x, y, rnd.choice('1t0!sSm'))
for y in range(13, 24, 3): c.r(8, y, 20, y, 'S')
c.circle(24, 14, 1.4, '0'); c.circle(24, 19, 1.4, '0'); c.r(23, 22, 25, 23, 'm')
c.r(8, 27, 10, 28, 'e'); c.r(21, 27, 23, 28, 'e')
add('tv', c, 'under')
# the masks: a gold grin in front of a purple frown, the two faces of the stage
c = C('under')
def mask(cx, cy, fill, shade, happy):
    c.ellipse(cx, cy, 7, 8, fill, shade)
    c.r(cx - 4, cy - 3, cx - 2, cy - 2, 'K'); c.r(cx + 2, cy - 3, cx + 4, cy - 2, 'K')
    if happy:
        for x in range(-3, 4): c.p(cx + x, cy + 3 + (1 if abs(x) < 3 else 0), 'K')
        c.r(cx - 2, cy + 4, cx + 2, cy + 4, 'K')
    else:
        for x in range(-3, 4): c.p(cx + x, cy + 4 - (1 if abs(x) < 3 else 0), 'K')
        c.p(cx - 4, cy - 1, 'L')
mask(19, 13, 'I', 'u', False)
mask(12, 18, 'g', 'G', True)
c.line(4, 24, 9, 22, 'x'); c.line(24, 6, 28, 4, 'x')
add('backstage', c, 'under')

for k, cv in I.items():
    cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
    cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(HERE, '..', '..', 'bot', 'emojis', f'rc_{k}.png'))
sheet = Image.new('RGBA', (len(I) * 140 + 10, 150), (49, 51, 56, 255))
for i, (k, cv) in enumerate(I.items()):
    t = cv.im.resize((128, 128), Image.NEAREST); sheet.paste(t, (8 + i * 140, 8), t)
sheet.save(os.path.join(OUT, 'preview-backstage.png'))
print('wrote', len(I))
