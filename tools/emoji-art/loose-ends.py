# Loose Ends: pets. One of each pet (the normal ones and the not-so-normal ones), a paw print for r!pet, a heart
# for love, a bowl of pet food and a tennis ball. Pink border: pets live with the social side.
# Run: python3 tools/emoji-art/loose-ends.py (writes to tools/emoji-art/out/, plus a preview sheet).
import os, math
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
COL = {'social': (255, 158, 203, 255)}
P.update({'q': (255, 230, 0), 'f': (232, 182, 132), 'F': (176, 126, 92), 'i': (255, 250, 220), 'm': (90, 96, 110), 'O': (24, 24, 30),
          'a': (46, 204, 113), 'A': (24, 130, 70), 'j': (110, 190, 255), 'J': (60, 120, 200), 'L': (190, 236, 255), 'D': (150, 190, 220),
          '1': (255, 255, 255), '2': (226, 232, 240), 'P': (70, 70, 84), 'z': (60, 60, 66), 'Z': (110, 110, 118), 'u': (170, 120, 230),
          'Q': (200, 220, 60), 'H': (140, 70, 30), 'v': (90, 50, 140), 'n2': (0, 0, 0)})
P.pop('n2')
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

def eyes(c, x1, x2, y, col='K'):
    c.p(x1, y, col); c.p(x1, y + 1, col); c.p(x2, y, col); c.p(x2, y + 1, col); c.p(x1, y, 'i') if False else None

# ---- Dog: a floppy-eared brown pup
c = C('social')
c.ellipse(16, 17, 8, 7.5, 'l', 'w')
c.ellipse(8.5, 16, 2.6, 5.5, 'W'); c.ellipse(23.5, 16, 2.6, 5.5, 'W')
c.ellipse(16, 21, 4.5, 3.2, 'c')
c.r(13, 14, 13, 15, 'K'); c.r(19, 14, 19, 15, 'K'); c.p(13, 14, 'i'); c.p(19, 14, 'i')
c.r(15, 19, 17, 20, 'K'); c.p(16, 22, 'K'); c.p(15, 23, 'K'); c.p(17, 23, 'K'); c.r(16, 24, 16, 25, 'k')
I['dog'] = c

# ---- Cat: grey tabby face with pointy ears
c = C('social')
c.poly([(8, 7), (14, 12), (8, 15)], 's'); c.poly([(24, 7), (18, 12), (24, 15)], 's')
c.p(9, 10, 'k'); c.p(9, 11, 'k'); c.p(23, 10, 'k'); c.p(23, 11, 'k')
c.ellipse(16, 17, 9, 8, 's', 'S')
c.r(15, 10, 17, 10, 'S'); c.r(14, 11, 18, 11, 'S'); c.r(16, 12, 16, 13, 'S')
c.r(12, 15, 13, 17, 'Q'); c.r(19, 15, 20, 17, 'Q'); c.r(12, 16, 13, 16, 'K'); c.r(19, 16, 20, 16, 'K')
c.r(15, 19, 17, 19, 'k'); c.p(16, 20, 'K'); c.p(15, 21, 'K'); c.p(17, 21, 'K')
c.line(5, 19, 11, 20, 't'); c.line(5, 22, 11, 21, 't'); c.line(21, 20, 27, 19, 't'); c.line(21, 21, 27, 22, 't')
I['cat'] = c

# ---- Hamster: round and orange with chubby cheeks
c = C('social')
c.circle(10, 9, 2.6, 'o'); c.circle(22, 9, 2.6, 'o'); c.p(10, 9, 'k'); c.p(22, 9, 'k')
c.ellipse(16, 17, 10, 9, 'o', 'G')
c.ellipse(16, 20, 7, 6, 'c')
c.circle(9.5, 19, 2.2, 'k'); c.circle(22.5, 19, 2.2, 'k')
c.r(12, 14, 13, 15, 'K'); c.r(19, 14, 20, 15, 'K'); c.p(12, 14, 'i'); c.p(19, 14, 'i')
c.r(15, 18, 17, 18, 'k'); c.p(16, 19, 'K'); c.r(15, 21, 15, 22, '1'); c.r(17, 21, 17, 22, '1')
I['hamster'] = c

# ---- Parrot: green with a red crest and a hooked yellow beak
c = C('social')
c.ellipse(16, 18, 7, 9, 'a', 'A')
c.poly([(12, 6), (16, 4), (18, 10), (13, 11)], 'r'); c.p(14, 5, 'x')
c.ellipse(15, 12, 5, 4.5, 'a')
c.r(13, 11, 14, 12, '1'); c.p(14, 12, 'K')
c.poly([(18, 11), (23, 12), (22, 16), (18, 15)], 'g'); c.p(22, 15, 'G'); c.p(21, 16, 'G')
c.ellipse(13, 20, 3.5, 6, 'A'); c.r(11, 22, 12, 26, 'j')
c.r(14, 27, 15, 28, 'g'); c.r(18, 27, 19, 28, 'g')
I['parrot'] = c

# ---- Raccoon: grey with the mask and striped ears
c = C('social')
c.poly([(7, 8), (12, 10), (9, 15)], 'S'); c.poly([(25, 8), (20, 10), (23, 15)], 'S'); c.p(9, 11, 'K'); c.p(23, 11, 'K')
c.ellipse(16, 17, 10, 8, 's', 'S')
c.ellipse(16, 21, 5, 4, '2')
c.r(9, 14, 23, 17, 'z'); c.r(15, 14, 17, 15, '2')
c.r(11, 15, 12, 16, '1'); c.r(20, 15, 21, 16, '1'); c.p(12, 16, 'K'); c.p(21, 16, 'K')
c.r(15, 19, 17, 20, 'K'); c.p(16, 22, 'K'); c.r(14, 23, 18, 23, 'K')
I['raccoon'] = c

# ---- Polar bear: big, white, a little blue in the shadows
c = C('social')
c.circle(9, 9, 3.2, '1'); c.circle(23, 9, 3.2, '1'); c.circle(9, 9, 1.4, 'D'); c.circle(23, 9, 1.4, 'D')
c.ellipse(16, 17, 11, 9.5, '1', 'L')
c.ellipse(16, 21, 5.5, 4, '2')
c.r(11, 14, 12, 15, 'K'); c.r(20, 14, 21, 15, 'K')
c.ellipse(16, 19, 2.3, 1.5, 'K'); c.p(16, 21, 'K'); c.r(14, 22, 18, 22, 'K')
I['polarbear'] = c

# ---- Catgirl: fluffy pink hair, big pink cat ears with pale insides, big violet eyes under the bangs
c = C('social')
P.update({'Pk': (255, 120, 190), 'Pd': (214, 70, 150), 'Pl': (255, 190, 225), 'sk': (255, 226, 214), 'sd': (236, 188, 176), 'ev': (150, 90, 210), 'eV': (90, 50, 150)})
c.poly([(6, 5), (14, 9), (8, 16)], 'Pk'); c.poly([(26, 5), (18, 9), (24, 16)], 'Pk')             # ears
c.ellipse(16, 16, 11, 10, 'Pk', 'Pd')                                                             # the hair
c.poly([(6, 5), (14, 9), (8, 16)], 'Pk'); c.poly([(26, 5), (18, 9), (24, 16)], 'Pk')
c.poly([(7, 7), (11.5, 9.5), (8.5, 13)], 'Pl'); c.poly([(25, 7), (20.5, 9.5), (23.5, 13)], 'Pl')
c.r(6, 17, 9, 27, 'Pk'); c.r(23, 17, 26, 27, 'Pk'); c.r(6, 23, 7, 27, 'Pd'); c.r(25, 23, 26, 27, 'Pd')   # side locks
c.ellipse(16, 20, 7, 6, 'sk', 'sd')                                                               # face
for x0, w, d in ((9, 5, 6), (13, 4, 5), (16, 4, 4), (19, 5, 6)): c.poly([(x0, 13), (x0 + w, 13), (x0 + w / 2, 13 + d)], 'Pk')   # bangs
for x in (13, 16, 19): c.line(x, 14, x, 17, 'Pd')                                                # strands between them
c.p(10, 9, 'Pl'); c.p(11, 9, 'Pl'); c.p(12, 8, 'Pl'); c.p(13, 8, 'Pl')                             # shine
c.r(11, 19, 14, 22, 'ev'); c.r(18, 19, 21, 22, 'ev'); c.r(11, 21, 14, 22, 'eV'); c.r(18, 21, 21, 22, 'eV')   # big eyes
c.r(11, 18, 14, 18, 'K'); c.r(18, 18, 21, 18, 'K'); c.p(12, 19, '1'); c.p(19, 19, '1'); c.p(13, 20, 'i'); c.p(20, 20, 'i')
c.r(10, 23, 11, 23, 'k'); c.r(21, 23, 22, 23, 'k')                                                 # blush
c.p(15, 24, 'Pd'); c.p(16, 25, 'Pd'); c.p(17, 24, 'Pd')                                            # a small cat mouth
I['catgirl'] = c

# ---- Pet Rock: a grey rock with googly eyes
c = C('social')
c.ellipse(16, 19, 11, 7.5, 'm', 'P'); c.p(10, 15, 'Z'); c.p(11, 14, 'Z'); c.p(12, 14, 'Z')
c.circle(12.5, 17, 2.6, '1'); c.circle(19.5, 17, 2.6, '1'); c.r(13, 17, 14, 18, 'K'); c.r(19, 16, 20, 17, 'K')
c.r(15, 22, 17, 22, 'K')
c.r(5, 27, 27, 27, 'A'); c.r(6, 26, 8, 26, 'a')
I['petrock'] = c

# ---- Paw print (r!pet)
c = C('social')
c.ellipse(16, 20, 6.5, 5.5, 'k', 'x')
for x, y in ((8, 13), (13, 9), (19, 9), (24, 13)): c.ellipse(x, y, 2.4, 3, 'k', 'x')
I['paw'] = c

# ---- Heart (love)
c = C('social')
c.circle(12, 13, 4.6, 'k', 'x'); c.circle(20, 13, 4.6, 'k', 'x'); c.poly([(7.4, 14), (24.6, 14), (16, 24)], 'k')
c.poly([(16, 14), (24.6, 14), (16, 24)], 'x'); c.p(10, 11, '1'); c.p(11, 10, '1')
I['love'] = c

# ---- Pet food: a bowl of kibble
c = C('social')
c.poly([(6, 17), (26, 17), (22, 26), (10, 26)], 'r'); c.poly([(16, 17), (26, 17), (22, 26), (16, 26)], 'R'); c.r(6, 17, 26, 17, 'x')
for x, y in ((9, 15), (12, 14), (15, 13), (18, 14), (21, 14), (24, 15), (11, 16), (14, 15), (17, 16), (20, 16), (23, 16), (16, 11)):
    c.r(x, y, x + 1, y + 1, 'w'); c.p(x, y, 'l')
c.r(14, 21, 18, 22, 'i'); c.p(15, 20, 'i'); c.p(17, 20, 'i')
I['petfood'] = c

# ---- Tennis ball (play)
c = C('social')
c.circle(16, 16, 9, 'Q', 'n'); c.circle(13, 12, 2, 'i')
for y in range(32):
    for x in range(32):
        if math.hypot(x - 16, y - 16) <= 8.5 and (abs(math.hypot(x - 4, y - 16) - 8) < 0.6 or abs(math.hypot(x - 28, y - 16) - 8) < 0.6): c.p(x, y, '1')
I['ball'] = c

for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
n = len(I); cols = 6; rows_n = math.ceil(n / cols)
sheet = Image.new('RGBA', (cols * 118 + 30, rows_n * 175 + 10), (49, 51, 56, 255)); d = ImageDraw.Draw(sheet)
for i, k in enumerate(I):
    t = I[k].im.resize((96, 96), Image.NEAREST); x = 15 + (i % cols) * 118; y0 = 10 + (i // cols) * 175
    sheet.paste(t, (x, y0), t); d.text((x, y0 + 100), k, fill=(180, 180, 180))
    s = I[k].im.resize((128, 128), Image.NEAREST).resize((22, 22), Image.LANCZOS); sheet.paste(s, (x, y0 + 125), s)
sheet.save(os.path.join(OUT, 'preview-loose-ends.png'))
print('wrote', n, 'emojis')
