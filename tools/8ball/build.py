"""Draws the Magic 8-Ball for r!8ball: a shaking ball (shake.gif) and one picture per answer (the blue die
floating up in the window). Pixel art, drawn small and scaled up. Run: python3 tools/8ball/build.py"""
import json, math, os, random
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'bot', '8ball')
S, Z = 144, 3               # drawn at 144×144, shown at 432×432
C = (72, 72)

# the classic twenty: ten yes, five maybe, five no
ANSWERS = [
    ('yes', 'It is certain.'), ('yes', 'It is decidedly so.'), ('yes', 'Without a doubt.'), ('yes', 'Yes, definitely.'),
    ('yes', 'You may rely on it.'), ('yes', 'As I see it, yes.'), ('yes', 'Most likely.'), ('yes', 'Outlook good.'),
    ('yes', 'Yes.'), ('yes', 'Signs point to yes.'),
    ('maybe', 'Reply hazy, try again.'), ('maybe', 'Ask again later.'), ('maybe', 'Better not tell you now.'),
    ('maybe', 'Cannot predict now.'), ('maybe', 'Concentrate and ask again.'),
    ('no', "Don't count on it."), ('no', 'My reply is no.'), ('no', 'My sources say no.'), ('no', 'Outlook not so good.'),
    ('no', 'Very doubtful.'),
]

# a 3×5 pixel font
F = {
 'A': ['010','101','111','101','101'], 'B': ['110','101','110','101','110'], 'C': ['011','100','100','100','011'],
 'D': ['110','101','101','101','110'], 'E': ['111','100','110','100','111'], 'F': ['111','100','110','100','100'],
 'G': ['011','100','101','101','011'], 'H': ['101','101','111','101','101'], 'I': ['1','1','1','1','1'],
 'J': ['001','001','001','101','010'], 'K': ['101','101','110','101','101'], 'L': ['100','100','100','100','111'],
 'M': ['101','111','111','101','101'], 'N': ['110','101','101','101','101'], 'O': ['010','101','101','101','010'],
 'P': ['110','101','110','100','100'], 'Q': ['010','101','101','110','011'], 'R': ['110','101','110','101','101'],
 'S': ['011','100','010','001','110'], 'T': ['111','010','010','010','010'], 'U': ['101','101','101','101','111'],
 'V': ['101','101','101','101','010'], 'W': ['101','101','111','111','101'], 'X': ['101','101','010','101','101'],
 'Y': ['101','101','010','010','010'], 'Z': ['111','001','010','100','111'],
 ',': ['00','00','00','01','10'], '.': ['0','0','0','0','1'], "'": ['1','1','0','0','0'],
 ' ': ['000','000','000','000','000'],
}
def width(word): return sum(len(F[ch][0]) + 1 for ch in word) - 1
def draw_text(px, x, y, word, col):
    for ch in word:
        g = F[ch]
        for r, row in enumerate(g):
            for c, bit in enumerate(row):
                if bit == '1': px[x + c, y + r] = col
        x += len(g[0]) + 1

INK = (12, 12, 18, 255); BALL = (24, 24, 32, 255); SHADE = (16, 16, 22, 255); RIM = (8, 8, 12, 255)
HI1 = (52, 52, 66, 255); HI2 = (92, 92, 112, 255); HI3 = (170, 170, 190, 255)
GLASS_RIM = (44, 44, 58, 255); LIQUID = (10, 20, 52, 255); LIQUID2 = (16, 30, 74, 255)
BLUE = (40, 78, 214, 255); BLUE_HI = (78, 116, 245, 255); BLUE_LO = (26, 52, 160, 255); TEXT = (236, 240, 255, 255)

def ball(dx=0, dy=0):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); px = im.load()
    cx, cy, R = C[0] + dx, C[1] + dy, 66
    for y in range(S):
        for x in range(S):
            d = math.hypot(x - cx, y - cy)
            if d <= R - 0.5:
                # lit from the top left, in flat pixel-art bands
                lx, ly = (x - cx + 24) / R, (y - cy + 27) / R
                l = math.hypot(lx, ly)
                px[x, y] = RIM if d > R - 2.5 else SHADE if l > 1.15 else BALL if l > 0.55 else HI1
    # the shine
    for (hx, hy, r, col) in ((-30, -32, 10, HI2), (-33, -35, 4, HI3)):
        for y in range(-r, r + 1):
            for x in range(-r, r + 1):
                if x * x + y * y * 1.6 <= r * r: px[cx + hx + x, cy + hy + y] = col
    return im, (cx, cy + 5)

def window(im, wc, liquid_t=1.0, bubbles=(), die=True, die_shift=0, tilt=0.0):
    px = im.load(); wx, wy = wc
    for y in range(-36, 37):
        for x in range(-36, 37):
            d = math.hypot(x, y)
            if d <= 36: px[wx + x, wy + y] = GLASS_RIM
            if d <= 34: px[wx + x, wy + y] = LIQUID2 if (29 <= d <= 32 and x < -4 and y < -4) else LIQUID   # a glint on the glass
    for (bx, by) in bubbles:
        if math.hypot(bx, by) < 31: px[wx + bx, wy + by] = (110, 140, 220, 255)
    return px

def triangle(im, wc, words, fade=1.0, shift=0):
    """The die's face: a blue triangle, point down, with the answer on it."""
    px = im.load(); wx, wy = wc[0], wc[1] + shift
    top, h, half = wy - 20, 48, 28
    def mix(a, b): return tuple(round(a[i] * fade + b[i] * (1 - fade)) for i in range(3)) + (255,)
    for y in range(h):
        w = half * (1 - y / h)
        for x in range(-int(w), int(w) + 1):
            X, Y = wx + x, top + y
            if math.hypot(X - wc[0], Y - wc[1]) > 33: continue
            edge = abs(x) >= int(w) - 0 or y == 0
            px[X, Y] = mix(BLUE_HI if y == 0 else BLUE_LO if edge else BLUE, LIQUID)
    if not words: return
    # lay the lines out from the top, where the triangle is widest
    y = top + 3
    for line in words:
        tx = wx - width(line) // 2
        col = mix(TEXT, BLUE)
        draw_text(px, tx, y, line, col)
        y += 7

def wrap(text):
    """Fits the answer into the triangle's narrowing rows."""
    words, rows = text.upper().split(), []
    limits = [int(2 * 28 * (1 - (3 + 7 * i + 4) / 48)) - 1 for i in range(5)]
    cur = ''
    for w in words:
        nxt = (cur + ' ' + w).strip()
        if width(nxt) <= limits[min(len(rows), 4)]: cur = nxt
        else: rows.append(cur); cur = w
    rows.append(cur)
    for i, r in enumerate(rows):
        assert width(r) <= limits[i], (text, rows)
    return rows

def big(im): return im.resize((S * Z, S * Z), Image.NEAREST)
def slug(t): return ''.join(c if c.isalnum() else '-' for c in t.lower()).strip('-').replace('--', '-')

os.makedirs(OUT, exist_ok=True)
manifest = []
for kind, text in ANSWERS:
    im, wc = ball(); window(im, wc); triangle(im, wc, wrap(text))
    name = slug(text)
    big(im).save(os.path.join(OUT, f'{name}.png'), optimize=True)
    manifest.append({'kind': kind, 'text': text, 'image': f'{name}.png'})

# the shake: the ball rattles, the liquid churns, the die tumbles in the murk
rng = random.Random(8)
frames, path = [], [(-4, 0), (4, -1), (-3, 1), (3, 0), (-2, -1), (2, 1), (-1, 0), (1, 0), (0, 0)]
for i, (dx, dy) in enumerate(path):
    im, wc = ball(dx, dy)
    window(im, wc, bubbles=[(rng.randint(-28, 28), rng.randint(-28, 28)) for _ in range(12)])
    if i >= 5: triangle(im, wc, [], fade=(i - 4) / 6, shift=14 - (i - 5) * 3)
    frames.append(big(im))
# one shared palette with no dithering, so the colors match the answer pictures; magenta marks the see-through part
KEY = (255, 0, 255)
def flat(f):
    bg = Image.new('RGB', f.size, KEY); bg.paste(f, mask=f.split()[3]); return bg
flats = [flat(f) for f in frames]
strip = Image.new('RGB', (S * Z, S * Z * len(flats)))
for i, f in enumerate(flats): strip.paste(f, (0, i * S * Z))
pal = strip.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
gif = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in flats]
p = pal.getpalette(); n = len(p) // 3
key = min(range(n), key=lambda i: sum((p[i * 3 + k] - KEY[k]) ** 2 for k in range(3)))
gif[0].save(os.path.join(OUT, 'shake.gif'), save_all=True, append_images=gif[1:], duration=[90] * (len(gif) - 1) + [400], loop=0, disposal=2, transparency=key, optimize=False)
with open(os.path.join(OUT, 'answers.json'), 'w') as f: json.dump(manifest, f, indent=1)
print(f'{len(manifest)} answers + shake.gif in bot/8ball/')
