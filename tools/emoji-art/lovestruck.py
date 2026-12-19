# The Lovestruck Crate (Valentine's Day 2027, crates series #1): the crate, its loot and the first Unusual effects.
# Pink border, like a valentine. Shapes are drawn from masks, then outlined and shaded, at 32x32.
# Run: python3 tools/emoji-art/lovestruck.py (writes to tools/emoji-art/out/, plus a preview sheet).
import os, math
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
BORDER = (255, 105, 160, 255)   # valentine pink
OL = (5, 7, 13)

def blank():
    return frame()
def put(im, x, y, c):
    if 2 <= x < 30 and 2 <= y < 30: im.putpixel((x, y), tuple(c) + (255,))
def heart_mask(cx, cy, s):
    """A heart centred near (cx, cy), about 2*s wide."""
    pts = set()
    for y in range(32):
        for x in range(32):
            u = (x + 0.5 - cx) / s; v = -(y + 0.5 - cy) / s
            if (u * u + v * v - 1) ** 3 - u * u * v ** 3 <= 0: pts.add((x, y))
    return pts
def outline(im, mask, col=OL):
    for (x, y) in mask:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            q = (x + dx, y + dy)
            if q not in mask: put(im, q[0], q[1], col)
def fill(im, mask, base, light, dark):
    """Base color, a light top-left rim and a dark bottom-right rim."""
    for (x, y) in mask:
        c = base
        if (x - 1, y) not in mask or (x, y - 1) not in mask: c = light
        if (x + 1, y) not in mask or (x, y + 1) not in mask: c = dark
        put(im, x, y, c)
def rect(x0, y0, x1, y1): return {(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)}
def disc(cx, cy, r): return {(x, y) for y in range(32) for x in range(32) if (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r}
def line(im, x0, y0, x1, y1, c):
    n = max(abs(x1 - x0), abs(y1 - y0))
    for i in range(n + 1):
        put(im, round(x0 + (x1 - x0) * i / n), round(y0 + (y1 - y0) * i / n), c)

PINK = ((255, 120, 170), (255, 186, 214), (196, 62, 112))
RED = ((222, 44, 64), (255, 110, 120), (140, 20, 40))
GOLD = ((255, 200, 61), (255, 236, 150), (196, 140, 20))
CREAM = ((240, 226, 196), (255, 246, 226), (196, 178, 146))
BROWN = ((120, 70, 40), (160, 100, 60), (80, 44, 24))
LEAF = ((92, 170, 70), (140, 210, 110), (50, 110, 40))

out = {}

# 💓 heartbeat: a pink heart with beat lines
im = blank(); m = heart_mask(16, 16.5, 8.2); outline(im, m); fill(im, m, *PINK)
put(im, 12, 12, (255, 240, 248)); put(im, 13, 12, (255, 240, 248)); put(im, 12, 13, (255, 240, 248))
for x, y in ((4, 15), (5, 14), (5, 16), (27, 15), (26, 14), (26, 16)): put(im, x, y, PINK[1])
out['heartbeat'] = im

# 💔 broken heart: two halves with a zig-zag crack between them, pulled a little apart
im = blank(); m = heart_mask(16, 16.5, 8.2)
zig = lambda y: 16 + (0 if y < 9 else 1 if y < 12 else -1 if y < 15 else 1 if y < 18 else -1 if y < 21 else 0)
left = {(x - 1, y) for (x, y) in m if x < zig(y)}; right = {(x + 1, y) for (x, y) in m if x >= zig(y)}
outline(im, left); outline(im, right); fill(im, left, *RED); fill(im, right, *RED)
put(im, 10, 12, (255, 200, 200)); put(im, 11, 12, (255, 200, 200)); put(im, 10, 13, (255, 200, 200))
out['broken_heart'] = im

# 💘 heart with an arrow through it
im = blank(); m = heart_mask(16, 17, 7.6); outline(im, m); fill(im, m, *RED)
line(im, 5, 25, 26, 7, (90, 58, 34)); line(im, 6, 25, 27, 7, (138, 90, 46))   # the shaft
for x, y in ((25, 6), (26, 6), (27, 6), (27, 7), (27, 8), (26, 7)): put(im, x, y, (196, 200, 210))   # the head
for x, y in ((24, 5), (28, 9)): put(im, x, y, OL)
for x, y in ((4, 24), (4, 25), (5, 26), (6, 26), (3, 26), (5, 27)): put(im, x, y, (240, 236, 224))   # fletching
put(im, 12, 13, (255, 180, 180))
out['cupid'] = im

# 💝 heart with a ribbon: the crate itself
im = blank(); m = heart_mask(16, 18, 7.8); outline(im, m); fill(im, m, *PINK)
rib = {(x, y) for (x, y) in m if x in (15, 16) or y in (17, 18)}
for (x, y) in rib: put(im, x, y, GOLD[0] if (x + y) % 3 else GOLD[2])
bow = rect(11, 7, 14, 10) | rect(17, 7, 20, 10)
outline(im, bow); fill(im, bow, *GOLD); put(im, 15, 9, GOLD[2]); put(im, 16, 9, GOLD[2]); put(im, 15, 8, GOLD[0]); put(im, 16, 8, GOLD[0])
for x in (12, 19): put(im, x, 8, GOLD[2])
out['crate_lovestruck'] = im

# 💌 a love letter: an envelope with a heart seal
im = blank(); env = rect(5, 9, 26, 23); outline(im, env); fill(im, env, *CREAM)
for i in range(11): put(im, 5 + i, 10 + i // 2 + i // 3, CREAM[2]); put(im, 26 - i, 10 + i // 2 + i // 3, CREAM[2])   # the flap
h = heart_mask(16, 17.5, 3.6); outline(im, h); fill(im, h, *RED)
out['love_letter'] = im

# 🌹 a rose: a red bloom on a green stem with a leaf
im = blank()
stem = rect(15, 17, 16, 28); outline(im, stem); fill(im, stem, *LEAF)
leaf = {(x, y) for (x, y) in disc(20.5, 22.5, 3.2) if y < 24} ; outline(im, leaf); fill(im, leaf, *LEAF)
bloom = disc(16, 11, 6.2); outline(im, bloom); fill(im, bloom, *RED)
for (x, y) in ((14, 9), (15, 9), (16, 9), (17, 10), (17, 11), (16, 12), (15, 12), (14, 11), (14, 10), (16, 10)): put(im, x, y, RED[2])
put(im, 15, 10, RED[1]); put(im, 12, 8, RED[1])
out['rose'] = im

# 🌸 a blossom: five pink petals and a yellow middle
im = blank(); petals = set()
for k in range(5):
    a = -math.pi / 2 + k * 2 * math.pi / 5
    petals |= disc(16 + math.cos(a) * 6, 16.5 + math.sin(a) * 6, 4.6)
outline(im, petals); fill(im, petals, *PINK)
mid = disc(16, 16.5, 2.4); outline(im, mid, GOLD[2]); fill(im, mid, *GOLD)
out['blossom'] = im

# 🍫 a chocolate bar, half unwrapped
im = blank(); bar = rect(8, 5, 23, 26); outline(im, bar); fill(im, bar, *BROWN)
for y in range(5, 17):
    for x in range(8, 24):
        if (x - 8) % 5 == 4 or (y - 5) % 4 == 3: put(im, x, y, BROWN[2])
wrap = rect(7, 16, 24, 27); outline(im, wrap); fill(im, wrap, *RED)
for x in range(7, 25): put(im, x, 16, GOLD[0])
for x in range(10, 22): put(im, x, 21, GOLD[1])
out['chocolate'] = im

sheet = Image.new('RGBA', (len(out) * 140 + 10, 300), (49, 51, 56, 255))
for i, (name, im) in enumerate(out.items()):
    big = im.resize((128, 128), Image.NEAREST); big.save(os.path.join(OUT, f'rc_{name}.png'))
    sheet.paste(big, (10 + i * 140, 10), big)
    for j, s in enumerate((22, 32, 48)):
        t = big.resize((s, s), Image.LANCZOS); sheet.paste(t, (10 + i * 140 + j * 44, 160), t)
sheet.save(os.path.join(OUT, 'preview-lovestruck.png'))
print('wrote', ', '.join('rc_' + n for n in out))
