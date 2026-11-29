# Main Street, part 2 (the emoji deep dive, Nov 29): the shelf signs that had none, the Rush Order, the Iso-Chess
# openings and piece skins, a handshake (trades, Good Friend), the loyalty levels without art, and an empty box.
# Run: python3 tools/emoji-art/main-street-2.py (writes to tools/emoji-art/out/, plus a preview sheet).
import os, math
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
STREET = (46, 204, 113, 255)    # Main Street (not GREEN: that name is the frame's border marker)
PINK = (255, 158, 203, 255)     # Odds & Ends shelf
CHESS = (110, 120, 240, 255)    # Iso-Chess shelf
P.update({'q': (255, 230, 0), 'Q': (160, 140, 0), 'v': (36, 52, 92), 'V': (60, 84, 140), 'm': (90, 96, 110), 'f': (232, 182, 132), 'F': (176, 126, 92),
          'j': (110, 190, 255), 'J': (60, 120, 200), 'z': (30, 32, 38), 'Z': (60, 62, 70), 'a': (46, 204, 113), 'A': (24, 130, 70), 'i': (255, 250, 220),
          'u': (170, 120, 230), 'I': (110, 70, 170), 'O': (24, 24, 30), 'P': (70, 70, 84), 'L': (190, 236, 255), 'D': (120, 190, 230),
          'H': (80, 200, 140), 'X': (30, 130, 90), 'xx': (0, 0, 0)})

class C:
    def __init__(s, border=STREET):
        global BORDER
        BORDER = border
        s.im = frame()
    def p(s, x, y, c):
        if 0 <= x < 32 and 0 <= y < 32 and c: s.im.putpixel((int(x), int(y)), P[c] + (255,))
    def r(s, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1): s.p(x, y, c)
    def circle(s, cx, cy, rad, c, c2=None):
        for y in range(32):
            for x in range(32):
                d = math.hypot(x - cx, y - cy)
                if d <= rad: s.p(x, y, c2 if c2 and (x - cx) + (y - cy) > rad * 0.6 else c)
    def rows(s, x0, y0, rows):
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch not in '. ': s.p(x0 + i, y0 + j, ch)

I = {}

# ---- Odds & Ends: a gift box tied with a big pink bow
c = C()
c.r(6, 15, 25, 27, 'k'); c.r(6, 15, 25, 16, 'h'); c.r(24, 15, 25, 27, 'x'); c.r(6, 27, 25, 27, 'x')
c.r(14, 15, 17, 27, 'q'); c.r(16, 15, 17, 27, 'Q')                      # ribbon down the front
c.r(4, 12, 27, 15, 'k'); c.r(4, 12, 27, 12, 'h'); c.r(4, 15, 27, 15, 'x'); c.r(14, 12, 17, 15, 'q')   # the lid
c.rows(7, 4, ['.qqq......qqq.', 'qyyqq....qqyyq', 'qyyyqq..qqyyyq', '.qqyyqqqqyyqq.', '...qqqyyqqq...', '....qqQQqq....'])   # the bow
I['shelf_fun'] = c

# ---- Profile: a painter's palette with dabs of colour and a brush
c = C()
c.circle(15, 17, 11, 'l', 'w')
c.circle(19, 21, 2.6, 'xx' if False else 'z'); c.circle(19, 21, 1.8, 'K')   # the thumb hole
c.circle(10, 12, 2, 'x'); c.circle(15, 10, 2, 'q'); c.circle(21, 12, 2, 'j'); c.circle(9, 19, 2, 'a'); c.circle(12, 24, 2, 'u')
for i in range(12): c.p(17 + i, 25 - i * 1.6 if False else 27 - i, 'd')
for i in range(10): c.p(18 + i, 27 - i, 'W')
c.r(26, 6, 28, 8, 'h'); c.r(26, 6, 28, 6, 't'); c.p(28, 5, 'x')
I['shelf_style'] = c

# ---- Iso-Chess: a pawn
def pawn(c, body, light, dark, x=16):
    c.circle(x, 9, 3.6, body, dark); c.p(x - 2, 7, light); c.p(x - 1, 7, light)
    c.r(x - 3, 13, x + 3, 14, body); c.r(x + 2, 13, x + 3, 14, dark)
    for y in range(15, 23):
        w = 2 + (y - 15) // 3
        c.r(x - w, y, x + w, y, body); c.p(x + w, y, dark); c.p(x - w + 1, y, light)
    c.r(x - 7, 23, x + 7, 25, body); c.r(x - 7, 23, x + 7, 23, light); c.r(x + 5, 23, x + 7, 25, dark)
    c.r(x - 8, 26, x + 8, 27, dark)
c = C(CHESS); pawn(c, 'h', 'i', 't'); I['shelf_chess'] = c

# ---- Collectible: a glass display case with a purple gem on a stand
c = C()
c.r(6, 6, 25, 23, 'L'); c.r(7, 7, 24, 22, 'v'); c.r(6, 6, 25, 6, 'h'); c.r(6, 6, 6, 23, 'h')
c.r(9, 8, 10, 14, 'L'); c.p(11, 8, 'L')                                  # glare on the glass
c.r(12, 18, 19, 22, 'l'); c.r(12, 18, 19, 18, 'g'); c.r(18, 18, 19, 22, 'w')   # the stand
c.rows(11, 9, ['..uuuuuu..', '.uiuuuuuu.', 'uuuuuuuuuu', '.uuuuuuII.', '..uuuuII..', '...uuII...', '....II....'])
c.r(4, 24, 27, 27, 'w'); c.r(4, 24, 27, 24, 'l'); c.r(4, 27, 27, 27, 'W'); c.r(14, 25, 17, 26, 'g')   # the base, with a brass plaque
I['shelf_rare'] = c

# ---- Rush Order: a parcel stamped RUSH, with speed lines
c = C(PINK)
c.r(9, 8, 28, 26, 'l'); c.r(9, 8, 28, 9, 'C'); c.r(27, 8, 28, 26, 'w'); c.r(9, 26, 28, 26, 'w')
c.r(17, 8, 19, 12, 'c'); c.r(17, 22, 19, 26, 'c')                     # tape, above and below the stamp
c.r(10, 13, 27, 21, 'x'); c.r(11, 14, 26, 20, 'c')                     # the stamp's box
L = {'R': ['xxx', 'x.x', 'xx.', 'x.x', 'x.x'], 'U': ['x.x', 'x.x', 'x.x', 'x.x', 'xxx'], 'S': ['xxx', 'x..', 'xxx', '..x', 'xxx'], 'H': ['x.x', 'x.x', 'xxx', 'x.x', 'x.x']}
for n, ch in enumerate('RUSH'): c.rows(12 + n * 4, 15, L[ch])
for y, n in ((11, 5), (17, 6), (23, 5)): c.r(1, y, 1 + n, y, 'h'); c.r(2, y + 1, 1 + n, y + 1, 't')
I['rushorder'] = c

# ---- The Gambit: a queen with a crown, a bold white piece
def base(c, body, light, dark, x=16):
    c.r(x - 7, 23, x + 7, 25, body); c.r(x - 7, 23, x + 7, 23, light); c.r(x + 5, 23, x + 7, 25, dark); c.r(x - 8, 26, x + 8, 27, dark)
c = C(CHESS)
c.rows(9, 3, ['..q..q..q..q..', '..q..q..q..q..', '.qyq.qyq.qyq.q', '.qqqqqqqqqqqq.', '.qQqqqqqqqqQq.'])   # crown points
for y in range(8, 23):
    w = 6 - (y - 8) // 4 if y < 17 else 3 + (y - 17) // 2
    c.r(16 - w, y, 16 + w, y, 'h'); c.p(16 + w, y, 't'); c.p(16 - w + 1, y, 'i')
c.r(12, 12, 20, 12, 'x'); c.r(13, 12, 13, 12, 'q'); c.r(16, 12, 16, 12, 'q'); c.r(19, 12, 19, 12, 'q')   # a jewelled band
base(c, 'h', 'i', 't')
I['chess_gambit'] = c

# ---- The Fortress: a rook, stone grey, with battlements
c = C(CHESS)
c.rows(8, 4, ['ss..ss..ss..ss..s', 'ss..ss..ss..ss..s'][:1])
for x in (8, 12, 16, 20): c.r(x, 4, x + 2, 7, 's'); c.r(x + 2, 4, x + 2, 7, 'S')
c.r(8, 8, 23, 10, 's'); c.r(8, 8, 23, 8, 't'); c.r(22, 8, 23, 10, 'S')
c.r(10, 11, 21, 22, 's'); c.r(10, 11, 11, 22, 't'); c.r(20, 11, 21, 22, 'S')
for y in (14, 18): c.r(10, y, 21, y, 'S')
for (x, y) in ((14, 12), (17, 16), (13, 20)): c.p(x, y, 'S')
c.r(15, 15, 16, 19, 'K'); c.p(15, 14, 'K')                              # an arrow slit
base(c, 's', 't', 'S')
I['chess_fortress'] = c

# ---- The Cavalry: a knight's horse head
c = C(CHESS)
c.rows(7, 4, ['.....ww.......', '....wwlw......', '...wwllww.....', '..wwlllllww...', '.wwlllKllllw..', 'wwllllllllllw.', 'wllllllllllllw',
              'wlllWWllllllWw', '.wwWW.wlllllWw', '......wlllllW.', '.....wllllllW.', '....wlllllllW.', '....wllllllWW.', '...wwllllllW..',
              '...wllllllllW.', '...wllllllllW.', '..wwwwwwwwwwWW'])
c.r(9, 5, 10, 9, 'd'); c.r(8, 7, 9, 11, 'd')                            # mane
base(c, 'w', 'l', 'W')
I['chess_cavalry'] = c

# ---- The piece skins: a king in each finish
def king(c, body, light, dark, trim):
    c.r(15, 2, 16, 8, trim); c.r(13, 4, 18, 5, trim)                      # the cross
    for y in range(9, 23):
        w = 5 if y < 12 else (3 if y < 18 else 3 + (y - 18) // 2)
        c.r(16 - w, y, 15 + w, y, body); c.p(15 + w, y, dark); c.p(16 - w + 1, y, light)
    c.r(11, 12, 20, 12, trim)
    c.r(9, 23, 22, 25, body); c.r(9, 23, 22, 23, light); c.r(20, 23, 22, 25, dark); c.r(8, 26, 23, 27, dark); c.r(8, 26, 23, 26, trim)
for name, body, light, dark, trim in (('skin_obsidian', 'O', 'P', 'K', 'g'), ('skin_jade', 'H', 'n', 'X', 'Y'),
                                       ('skin_crimson', 'r', 'x', 'R', 'h'), ('skin_frost', 'D', 'L', 'J', 'h')):
    c = C(CHESS); king(c, body, light, dark, trim); I[name] = c

# ---- A handshake: two hands, two sleeves
c = C()
c.r(1, 12, 8, 21, 'V'); c.r(1, 12, 8, 12, 'j'); c.r(7, 12, 8, 21, 'v')    # blue sleeve (left)
c.r(23, 12, 30, 21, 'a'); c.r(23, 12, 30, 12, 'n'); c.r(23, 12, 24, 21, 'A')   # green sleeve (right)
c.rows(9, 11, ['...ffffff.....', '.ffffffffff...', 'ffffFFfffffff.', 'fffFffffffffff', 'ffFfffffffffff', 'fffffffFfFfFff', '.ffffffffffff.', '..ffFFFFfff...', '....fffff.....'])
c.rows(16, 11, ['......ff', '.....fff', '....ffff', '...fffff', '..fffff.', '.ffff...'])
for x in (13, 16, 19): c.p(x, 16, 'F')
I['handshake'] = c

# ---- Familiar Face: a round, friendly face (Marquez is starting to recognise you)
c = C()
c.circle(16, 16, 11, 'g', 'G'); c.circle(13, 12, 3, 'y')
c.r(11, 12, 12, 15, 'K'); c.r(20, 12, 21, 15, 'K')
c.p(9, 19, 'K'); c.p(10, 20, 'K'); c.r(11, 21, 21, 21, 'K'); c.p(22, 20, 'K'); c.p(23, 19, 'K')
c.r(8, 17, 9, 18, 'k'); c.r(23, 17, 24, 18, 'k')
I['familiar'] = c

# ---- Family: a little house with a heart in the window
c = C()
for y in range(5, 15):
    w = (y - 5) + 2
    c.r(16 - w, y, 15 + w, y, 'r'); c.p(15 + w, y, 'R'); c.p(16 - w, y, 'x')
c.r(21, 5, 23, 11, 'W'); c.r(21, 4, 23, 4, 's')                          # chimney
c.r(7, 15, 24, 27, 'c'); c.r(22, 15, 24, 27, 'C'); c.r(7, 15, 24, 15, 'C')
c.r(9, 18, 14, 27, 'w'); c.r(9, 18, 14, 18, 'l'); c.p(13, 23, 'g')       # door
c.r(17, 18, 22, 23, 'y'); c.r(17, 18, 22, 18, 'Y')                        # a lit window
c.rows(18, 19, ['x.x', 'xxx', '.x.'])
c.r(4, 27, 27, 27, 'A'); c.r(4, 28, 27, 28, 'n')
I['family'] = c

# ---- An empty box (the loyalty levels you haven't reached)
c = C()
c.r(8, 8, 23, 23, 'P'); c.r(10, 10, 21, 21, 'v'); c.r(8, 8, 23, 8, 'm'); c.r(8, 8, 8, 23, 'm')
I['unchecked'] = c

for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
n = len(I)
cols = 8; rows_n = math.ceil(n / cols)
sheet = Image.new('RGBA', (cols * 118 + 30, rows_n * 175 + 10), (49, 51, 56, 255)); d = ImageDraw.Draw(sheet)
for i, k in enumerate(I):
    t = I[k].im.resize((96, 96), Image.NEAREST); x = 15 + (i % cols) * 118; y0 = 10 + (i // cols) * 175
    sheet.paste(t, (x, y0), t); d.text((x, y0 + 100), k, fill=(180, 180, 180))
    s = I[k].im.resize((128, 128), Image.NEAREST).resize((22, 22), Image.LANCZOS); sheet.paste(s, (x, y0 + 125), s)
sheet.save(os.path.join(OUT, 'preview-main-street-2.png'))
print('wrote', n, 'emojis')
