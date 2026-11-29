# The rest (the emoji deep dive, Nov 29: "I Finally Got To Finishing All The Emojis"): every standard emoji the bot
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

# ======================================================== the Rend-Sino
def heart(c, cx, cy, col, dark):
    c.circle(cx - 4, cy - 2, 4.4, col, dark); c.circle(cx + 4, cy - 2, 4.4, col, dark); c.poly([(cx - 8.4, cy - 1), (cx + 8.4, cy - 1), (cx, cy + 9)], col)
    c.p(cx - 6, cy - 4, 'i'); c.p(cx - 5, cy - 5, 'i')
def spade(c, cx, cy, col, dark):
    c.poly([(cx, cy - 9), (cx + 8.4, cy + 1), (cx - 8.4, cy + 1)], col); c.circle(cx - 4, cy + 2, 4.4, col); c.circle(cx + 4, cy + 2, 4.4, col, dark)
    c.poly([(cx, cy + 2), (cx + 4, cy + 9), (cx - 4, cy + 9)], col)
def club(c, cx, cy, col, dark):
    c.circle(cx, cy - 4, 4.2, col); c.circle(cx - 5, cy + 2, 4.2, col); c.circle(cx + 5, cy + 2, 4.2, col, dark)
    c.poly([(cx, cy), (cx + 4, cy + 9), (cx - 4, cy + 9)], col)
def diamond_suit(c, cx, cy, col, dark):
    c.poly([(cx, cy - 10), (cx + 8, cy), (cx, cy + 10), (cx - 8, cy)], col); c.poly([(cx, cy), (cx + 8, cy), (cx, cy + 10)], dark)
for name, fn, col, dark in (('suit_spade', spade, 'z', 'O'), ('suit_club', club, 'z', 'O'), ('suit_heart', heart, 'x', 'R'), ('suit_diamond', diamond_suit, 'x', 'R')):
    c = C('casino'); c.r(6, 4, 25, 27, 'h'); c.r(6, 4, 25, 4, '1'); c.r(24, 4, 25, 27, 't'); c.r(6, 27, 25, 27, 't')   # a card
    fn(c, 16, 15, col, dark); add(name, c, 'casino')

# the derby: a racehorse with a jockey, and a chequered flag
c = C('casino')
c.rows(3, 8, ['............ww..', '...........wwlw.', '..........wwllww', '.........wwlllKw', '...wwwwwwwlllll.', '..wwllllllllllW.', '.wwllllllllllW..',
              'wwlllllllllWW...', 'wlllllllllW.....', 'w.WlW..WlW......', '..W.W..W.W......', '..W..W.W..W.....', '.W...W.W...W....'])
c.r(12, 5, 15, 8, 'x'); c.r(13, 3, 15, 5, 'q'); c.p(16, 9, 'f')        # jockey silks and cap
c.r(1, 27, 30, 27, 'n')
add('racehorse', c, 'casino')
c = C('casino'); c.r(7, 4, 8, 28, 'S')
for y in range(5, 18):
    for x in range(9, 26):
        c.p(x, y + (1 if 13 <= x <= 20 else 0), 'h' if ((x - 9) // 3 + (y - 5) // 3) % 2 == 0 else 'z')
add('finish_flag', c, 'casino')
# coinflip tails: a coin with an eagle
c = C('casino'); c.circle(16, 16, 12, 'g', 'G'); c.ring(16, 16, 10, 11, 'G')
c.rows(8, 10, ['k.k.....k.k', 'kkkk...kkkk', '.kkkkkkkkk.', '...kkkkk...', '....kKk....', '...kk.kk...', '..k.....k..'])
c.circle(16, 10, 1.5, 'K'); add('eagle', c, 'casino')
P['k'] = (255, 158, 203)
# money flying away (a loss)
c = C('casino')
for (x, y, t) in ((5, 14, 0), (14, 9, 1), (21, 16, 0)):
    c.poly([(x, y + 3), (x + 9, y + t), (x + 10, y + 5 + t), (x + 1, y + 8)], 'a'); c.circle(x + 5, y + 4 + t / 2, 1.6, 'A')
    c.poly([(x + 3, y + 2), (x - 1, y - 2), (x + 1, y + 2)], 'h'); c.poly([(x + 7, y + 1), (x + 11, y - 3), (x + 9, y + 1)], 'h')
add('lost_money', c, 'casino')
# a seat at the table, and whose turn it is
c = C('casino'); c.r(9, 4, 22, 16, 'x'); c.r(10, 5, 21, 15, 'R'); c.r(9, 17, 23, 19, 'w'); c.r(9, 17, 23, 17, 'l')
c.r(10, 20, 11, 28, 'W'); c.r(21, 20, 22, 28, 'W'); c.r(12, 23, 20, 23, 'd'); add('chair', c, 'casino')
c = C('casino'); c.rows(5, 10, ['.......ff.......', '.......fFf......', 'fffffffffffff...', 'ffffffffffffffff', 'fffffffffffff.FF', '......ffffffff..', '......fffffff...', '.......fffff....'])
c.r(3, 11, 6, 17, 'u'); add('pointer', c, 'casino')
# VIP Platinum: a platinum disc with a shine
c = C('casino'); c.circle(16, 16, 12, '0', '!'); c.circle(16, 16, 4, 'v'); c.circle(16, 16, 1.6, 'K'); c.ring(16, 16, 7, 7.6, '@')
c.line(9, 9, 13, 13, '1'); c.line(10, 8, 14, 12, '@'); add('platinum', c, 'casino')
# Ride the Bus: a red double-decker
c = C('casino'); c.r(4, 7, 27, 24, 'x'); c.r(4, 7, 27, 8, 'r'); c.r(26, 7, 27, 24, 'R')
for x in (6, 11, 16, 21): c.r(x, 10, x + 3, 13, 'j'); c.r(x, 16, x + 3, 19, 'j'); c.p(x, 10, 'L')
c.r(4, 15, 27, 15, 'R'); c.r(3, 24, 28, 24, 'e')
for cx in (9, 22): c.circle(cx, 25, 2.6, 'z', 'E'); c.p(cx, 25, 's')
add('bus', c, 'casino')
# the heist crew: the hacker's laptop, the driver's car, the muscle
c = C('casino'); c.r(6, 6, 25, 19, 'e'); c.r(7, 7, 24, 18, 'z'); c.r(8, 8, 23, 17, 'O')
for y, w in ((9, 8), (11, 12), (13, 6), (15, 10)): c.r(9, y, 9 + w, y, 'a')
c.p(20, 15, 'a'); c.poly([(3, 20), (28, 20), (30, 25), (1, 25)], 's'); c.r(3, 20, 28, 20, 't'); c.r(12, 22, 19, 23, 'S')
add('laptop', c, 'casino')
c = C('casino'); c.poly([(3, 17), (8, 10), (21, 10), (26, 16), (29, 17), (29, 23), (3, 23)], 'z'); c.poly([(9, 11), (14, 11), (14, 16), (5, 16)], 'D')
c.poly([(16, 11), (20, 11), (24, 16), (16, 16)], 'D'); c.r(3, 17, 29, 17, 'Z'); c.p(28, 19, 'q'); c.p(3, 19, 'x')
for cx in (9, 23): c.circle(cx, 23, 3.2, 'O', 'z'); c.circle(cx, 23, 1.3, 's')
add('car', c, 'casino')
c = C('casino'); c.rows(4, 5, ['......ffff..............', '.....fffffff............', '....ffFfffff............', '....fffffFff............', '...fffffffff............',
                                '..fffffffffff...........', '..fffffffffffff.........', '.fffffffffffffffff......', '.ffffffffffffffffff.....', 'fffffffffffffffffffff...',
                                'fffffffffffffffffffffff.', 'ffffffffffFFFFfffffffff.', 'fffffffffFFfffffffffff..', '.ffffffffFfffffffffff...', '..fffffffffffffffff.....',
                                '...ffffffffffffff.......', '.....fffffffffff........'])
c.r(3, 22, 10, 27, 'r'); c.r(3, 22, 10, 22, 'x')   # sleeve
add('muscle', c, 'casino')
# the cowboy (a train robbery)
c = C('casino'); c.ellipse(16, 12, 13, 2.2, 'w', 'W'); c.r(10, 4, 21, 11, 'w'); c.r(10, 4, 21, 5, 'l'); c.r(10, 9, 21, 10, 'R')
c.circle(16, 19, 6, 'f', 'F'); c.r(13, 18, 14, 19, 'K'); c.r(18, 18, 19, 19, 'K'); c.r(10, 21, 22, 27, 'x'); c.r(10, 21, 22, 22, 'r'); c.rows(11, 23, ['h.h.h.h.h.h'])
add('cowboy', c, 'casino')

# ======================================================== work: the companies' tasks
c = C('work'); c.poly([(6, 5), (26, 5), (26, 15), (16, 28), (6, 15)], 'J'); c.poly([(8, 7), (24, 7), (24, 15), (16, 25), (8, 15)], '2')
c.poly([(16, 7), (24, 7), (24, 15), (16, 25)], 'J'); c.r(15, 9, 17, 21, 'h'); c.r(11, 12, 21, 14, 'h'); add('shield', c, 'work')
c = C('work'); c.r(4, 12, 27, 26, 'x'); c.r(4, 12, 27, 13, 'r'); c.r(26, 12, 27, 26, 'R'); c.r(4, 17, 27, 18, 'R')
c.r(11, 7, 20, 8, 's'); c.r(11, 7, 12, 12, 's'); c.r(19, 7, 20, 12, 's'); c.r(14, 16, 17, 19, 's'); c.r(14, 16, 17, 16, 't'); add('toolbox', c, 'work')
c = C('work'); c.poly([(3, 25), (28, 25), (28, 10), (3, 17)], 'g'); c.poly([(3, 25), (28, 25), (28, 22)], 'G'); c.r(3, 25, 28, 25, 'G')
for (x, y, r_) in ((9, 20, 1.8), (16, 18, 1.4), (22, 16, 2.0), (13, 23, 1.2), (24, 21, 1.3)): c.circle(x, y, r_, 'G')
add('cheese', c, 'work')
c = C('work'); c.poly([(10, 5), (12, 4), (24, 20), (22, 27), (17, 26)], 'a'); c.poly([(12, 4), (24, 20), (22, 27)], 'A'); c.r(9, 3, 11, 6, 'A'); c.p(14, 9, 'n'); c.p(15, 11, 'n')
add('jalapeno', c, 'work')
c = C('work'); c.ellipse(16, 17, 10, 11, 'A'); c.ellipse(16, 17, 8, 9, 'n'); c.ellipse(16, 17, 6.5, 7.5, '6'); c.circle(16, 19, 3.6, 'w', 'W'); c.p(15, 18, 'l')
add('guac', c, 'work')
c = C('work')
for (x, y, a_) in ((10, 11, 0), (19, 9, 1), (8, 19, 1), (17, 17, 0), (22, 22, 1), (12, 25, 0)):
    c.ellipse(x, y, 4, 2.8, 'B', 'M'); c.p(x - 1, y - 1, 'r')
add('beans', c, 'work')
c = C('work'); c.r(8, 6, 23, 27, '#'); c.r(9, 7, 22, 26, 'h'); c.r(9, 7, 22, 9, '1'); c.r(21, 7, 22, 26, 't'); c.r(8, 6, 23, 6, 'J'); c.r(12, 14, 19, 18, '2'); c.r(13, 15, 18, 17, 'h')
add('sourcream', c, 'work')
c = C('work'); c.ellipse(16, 15, 11, 9, 'k'); c.ellipse(16, 15, 11, 9, 'k', 'K')
c.ellipse(16, 15, 11, 9, 'k')
for (x0, y0, x1, y1) in ((8, 11, 12, 16), (12, 9, 16, 14), (16, 10, 20, 16), (21, 12, 23, 18), (10, 18, 15, 21), (17, 18, 21, 21)): c.line(x0, y0, x1, y1, 'x')
c.r(14, 24, 18, 28, 'k'); add('brain', c, 'work')
c = C('work'); c.r(4, 10, 27, 21, 'z'); c.r(4, 10, 27, 11, 'Z'); c.circle(6, 18, 5, 'z'); c.circle(25, 18, 5, 'z')
c.r(8, 14, 9, 19, 'e'); c.r(6, 16, 11, 17, 'e'); c.circle(22, 15, 1.3, 'x'); c.circle(25, 17, 1.3, 'a'); c.circle(19, 17, 1.3, 'j'); c.circle(22, 19, 1.3, 'q')
add('gamepad', c, 'work')
c = C('work'); c.rows(7, 6, ['..a......a..', '...a....a...', '..aaaaaaaa..', '.aaKaaaaKaa.', 'aaaaaaaaaaaa', 'a.aaaaaaaa.a', 'a.a......a.a', '...aa..aa...'], );
c.im = c.im.resize((32, 32), Image.NEAREST)
big = Image.new('RGBA', (32, 32), (0, 0, 0, 0)); BORDER = COL['work']; base = frame()
inv = ['..a......a..', '...a....a...', '..aaaaaaaa..', '.aaKaaaaKaa.', 'aaaaaaaaaaaa', 'a.aaaaaaaa.a', 'a.a......a.a', '...aa..aa...']
c = C('work')
for j, row in enumerate(inv):
    for i, ch in enumerate(row):
        if ch != '.':
            for dy in range(2):
                for dx in range(2): c.p(4 + i * 2 + dx, 8 + j * 2 + dy, ch if ch != 'a' else ('n' if dy == 0 else 'a'))
add('bug', c, 'work')
c = C('work'); c.r(4, 25, 27, 26, 'h')
for (x, h, col, dk) in ((6, 8, 'j', 'J'), (12, 14, 'a', 'A'), (18, 11, 'q', 'Q'), (24, 18, 'x', 'R')): c.r(x, 25 - h, x + 3, 24, col); c.r(x + 3, 25 - h, x + 3, 24, dk)
add('bar_chart', c, 'work')
c = C('work'); c.r(7, 5, 24, 28, 'w'); c.r(8, 6, 23, 27, 'h'); c.r(12, 3, 19, 7, 's'); c.r(13, 4, 18, 5, 't')
for y in (11, 15, 19, 23): c.r(10, y, 11, y + 1, 'a'); c.r(13, y, 21, y, 'S')
add('clipboard', c, 'work')
c = C('work'); c.r(6, 4, 22, 27, 'h'); c.r(6, 4, 22, 4, '1'); c.r(21, 4, 22, 27, 't')
for y in (8, 11, 14, 17, 20): c.r(9, y, 19, y, 'S')
c.line(26, 6, 15, 24, 'q', 2); c.line(27, 5, 26, 6, 'x', 2); c.p(14, 25, 'z'); add('memo', c, 'work')

# ======================================================== the docks
c = C('docks'); c.r(1, 20, 30, 28, 'J'); c.r(1, 20, 30, 20, '2')
for x in range(2, 30, 4): c.p(x, 22, 'j'); c.p(x + 2, 25, 'j')
c.r(3, 13, 28, 15, 'l'); c.r(3, 13, 28, 13, 'c'); c.r(3, 15, 28, 15, 'w')
for x in (5, 13, 21, 27): c.r(x, 16, x + 1, 26, 'W')
c.r(24, 6, 25, 13, 'W'); c.r(22, 6, 27, 7, 'x'); add('pier', c, 'docks')
c = C('docks')
for y in range(3, 30):
    off = int(3 * math.sin(y / 3.2)); c.r(9 + off, y, 22 + off, y, '2'); c.p(9 + off, y, 'J'); c.p(22 + off, y, 'J')
    if y % 4 == 0: c.r(12 + off, y, 15 + off, y, 'j')
c.r(1, 3, 8 + int(3 * math.sin(0)), 29, 'n')
for y in range(3, 30): off = int(3 * math.sin(y / 3.2)); c.r(1, y, 8 + off, y, 'n'); c.r(23 + off, y, 30, y, 'n'); c.p(8 + off, y, 'N'); c.p(23 + off, y, 'N')
add('river', c, 'docks')
c = C('docks'); c.r(1, 4, 30, 14, 'L'); c.poly([(1, 15), (8, 7), (14, 13), (20, 6), (30, 15)], 'S'); c.poly([(6, 9), (8, 7), (10, 9)], 'h'); c.poly([(18, 8), (20, 6), (22, 8)], 'h')
c.r(1, 15, 30, 22, 'J'); c.r(1, 15, 30, 15, '2')
for x in range(3, 29, 5): c.r(x, 18, x + 2, 18, 'j')
c.r(1, 23, 30, 28, 'n'); c.r(1, 23, 30, 23, 'N'); add('lake', c, 'docks')
c = C('docks'); c.r(1, 18, 30, 28, '#'); c.r(1, 18, 30, 18, '1'); c.ellipse(16, 23, 6, 2.5, 'J'); c.ellipse(16, 23, 4.5, 1.6, '3')
c.line(16, 23, 23, 8, 'w'); c.line(23, 8, 23, 22, 's'); c.r(4, 10, 9, 18, 'h'); c.r(4, 10, 9, 10, '1'); c.r(5, 8, 8, 10, 'x')   # an ice-fishing rod and a bucket
c.poly([(12, 18), (14, 12), (16, 18)], 'L'); add('ice', c, 'docks')
c = C('docks'); c.r(1, 1, 30, 30, 'Z') if False else None
c.circle(16, 16, 12, 's', 'S'); c.circle(16, 16, 10, 'm')
for y in range(8, 25, 3): c.r(8, y, 24, y, 'S')
c.circle(16, 16, 4, 'O'); c.p(14, 14, 'a'); c.p(18, 18, 'a'); c.p(16, 13, 'A')   # something glows inside
add('sewer', c, 'docks')
c = C('docks'); c.poly([(13, 4), (19, 4), (19, 9), (22, 13), (22, 27), (10, 27), (10, 13), (13, 9)], 'H'); c.r(13, 3, 19, 4, 'w')
c.poly([(19, 9), (22, 13), (22, 27), (19, 27)], 'X'); c.r(12, 15, 20, 22, 'c'); c.r(13, 17, 19, 17, 'C'); c.r(13, 19, 18, 19, 'C'); c.p(12, 13, 'L'); c.p(12, 14, 'L')
add('bottle', c, 'docks')
c = C('docks')
for t in range(0, 360, 6):
    a_ = math.radians(t); r_ = 4 + t / 60
    c.p(16 + r_ * math.cos(a_), 16 + r_ * math.sin(a_), 'l'); c.p(16 + r_ * math.cos(a_) + 1, 16 + r_ * math.sin(a_), 'w')
c.line(22, 20, 28, 27, 'l', 2); add('rope', c, 'docks')
c = C('docks'); c.r(3, 4, 28, 27, 'c'); c.r(3, 4, 28, 4, 'i'); c.r(3, 27, 28, 27, 'C')
c.poly([(5, 8), (15, 6), (16, 16), (6, 18)], '2'); c.poly([(18, 14), (26, 11), (26, 22), (19, 24)], 'n'); c.poly([(5, 20), (12, 21), (11, 25), (5, 25)], 'n')
for (x, y) in ((13, 18), (15, 19), (17, 18), (19, 17)): c.p(x, y, 'x')
c.rows(21, 6, ['x.x', '.x.', 'x.x']); add('map', c, 'docks')
c = C('docks')
for (x, y, s_) in ((16, 16, 9), (24, 7, 4), (8, 24, 3)):
    c.poly([(x, y - s_), (x + s_ * 0.28, y - s_ * 0.28), (x + s_, y), (x + s_ * 0.28, y + s_ * 0.28), (x, y + s_), (x - s_ * 0.28, y + s_ * 0.28), (x - s_, y), (x - s_ * 0.28, y - s_ * 0.28)], 'q')
    c.p(x, y, 'i')
add('sparkle', c, 'general')

# ======================================================== the city and the market
c = C('city')
for (x, w, h, col) in ((3, 6, 14, 'V'), (9, 7, 20, 'J'), (16, 5, 12, 'v'), (21, 8, 17, 'V')):
    c.r(x, 28 - h, x + w - 1, 27, col); c.r(x + w - 1, 28 - h, x + w - 1, 27, 'v')
    for yy in range(30 - h, 26, 3):
        for xx in range(x + 1, x + w - 2, 2): c.p(xx, yy, 'q' if (xx + yy) % 3 else 'Q')
c.r(12, 4, 12, 7, 's'); c.r(1, 28, 30, 28, 'e'); add('city', c, 'city')
c = C('city')
for (x, y, col, rf) in ((3, 15, 'c', 'x'), (17, 13, 'h', 'J'), (10, 19, 'l', 'A')):
    c.poly([(x - 1, y), (x + 6, y - 6), (x + 13, y)], rf); c.r(x, y, x + 12, y + 9, col); c.r(x + 5, y + 4, x + 7, y + 9, 'W'); c.r(x + 9, y + 2, x + 11, y + 4, 'j')
add('houses', c, 'city')
c = C('city'); c.r(4, 12, 19, 22, 'x'); c.r(4, 12, 19, 13, 'r'); c.r(13, 6, 19, 12, 'R'); c.r(14, 7, 18, 11, 'j'); c.r(20, 16, 28, 22, 'x'); c.r(26, 12, 27, 16, 'S')
c.circle(10, 23, 5.5, 'z', 'E'); c.circle(10, 23, 2.4, 's'); c.circle(24, 25, 3.5, 'z', 'E'); c.circle(24, 25, 1.4, 's'); add('tractor', c, 'city')
c = C('general'); c.poly([(16, 4), (29, 27), (3, 27)], 'q'); c.poly([(16, 4), (29, 27), (16, 27)], 'G'); c.r(15, 11, 17, 20, 'z'); c.r(15, 23, 17, 25, 'z')
add('warning', c, 'general')
c = C('market'); c.circle(16, 17, 10, 'w', 'W'); c.circle(8, 8, 4, 'w', 'W'); c.circle(24, 8, 4, 'w', 'W'); c.circle(8, 8, 2, 'l'); c.circle(24, 8, 2, 'l')
c.ellipse(16, 21, 5, 4, 'l'); c.r(15, 19, 17, 20, 'K'); c.r(11, 14, 12, 15, 'K'); c.r(20, 14, 21, 15, 'K'); add('bear', c, 'market')
c = C('market'); c.ellipse(15, 17, 11, 7, 'A', 'X')
for (x, y) in ((10, 14), (15, 12), (20, 14), (12, 19), (18, 19)): c.circle(x, y, 2, 'n')
c.circle(27, 18, 3, 'H'); c.p(28, 17, 'K'); c.r(6, 23, 8, 26, 'H'); c.r(21, 23, 23, 26, 'H'); add('turtle', c, 'market')
c = C('market'); c.poly([(5, 26), (8, 4), (14, 12), (18, 12), (24, 4), (27, 26), (16, 29)], 's'); c.poly([(16, 12), (18, 12), (24, 4), (27, 26), (16, 29)], 'S')
c.poly([(8, 8), (10, 7), (12, 11)], 'k'); c.poly([(24, 8), (22, 7), (20, 11)], 'k'); c.r(10, 16, 12, 17, 'q'); c.r(20, 16, 22, 17, 'q'); c.circle(16, 25, 2, 'K'); c.r(13, 21, 19, 27, 't'); c.circle(16, 23, 1.5, 'K')
add('wolf', c, 'market')
c = C('market'); c.poly([(4, 8), (12, 12), (12, 18), (4, 22)], 'q'); c.r(12, 11, 22, 19, 'S'); c.r(12, 11, 22, 12, 't'); c.r(22, 9, 26, 21, 'e'); c.r(22, 9, 26, 10, 'Z')
c.poly([(2, 4), (5, 8), (5, 22), (2, 26)], 'Y'); add('spotlight', c, 'market')

# ======================================================== social, holidays, the birthday
for name, col, dark, hi in (('medal_gold', 'g', 'G', 'Y'), ('medal_silver', '0', '!', '@'), ('medal_bronze', '8', '9', 'l')):
    c = C('social'); c.poly([(8, 3), (14, 3), (18, 14), (14, 15)], 'x'); c.poly([(24, 3), (18, 3), (14, 14), (18, 15)], 'J')
    c.circle(16, 20, 8, col, dark); c.circle(16, 20, 5.5, hi if name != 'medal_gold' else col); c.circle(16, 20, 5.5, col, dark); c.ring(16, 20, 5.5, 6.3, hi)
    c.rows(15, 17, ['.' + hi, hi + hi, '.' + hi, '.' + hi, hi + hi + hi][:5]); add(name, c, 'social')
c = C('social'); c.ellipse(16, 12, 8, 9.5, 'x', 'R'); c.p(12, 7, 'k'); c.p(12, 8, 'k'); c.p(13, 6, 'k'); c.poly([(15, 21), (17, 21), (16, 23)], 'R')
c.line(16, 23, 14, 29, 'h'); add('balloon', c, 'social')
c = C('social'); c.r(5, 7, 26, 27, 'h'); c.r(5, 7, 26, 12, 'x'); c.r(9, 4, 10, 9, 's'); c.r(21, 4, 22, 9, 's')
for yy in (15, 19, 23):
    for xx in range(8, 25, 4): c.r(xx, yy, xx + 1, yy + 1, 'S' if (xx, yy) != (16, 19) else 'x')
add('calendar', c, 'social')
c = C('social'); c.r(8, 5, 23, 27, 'w'); c.r(8, 5, 23, 6, 'l'); c.circle(16, 14, 6, 'c'); c.circle(16, 14, 6, 'c'); c.ring(16, 14, 5.6, 6.4, 'g')
c.line(16, 14, 16, 10, 'K'); c.line(16, 14, 19, 14, 'K'); c.r(15, 21, 16, 26, 'g'); c.circle(15, 25, 1.6, 'g'); add('clock', c, 'social')
c = C('social'); c.r(6, 9, 25, 23, 'Z'); c.r(7, 10, 24, 22, 'z'); c.r(8, 11, 20, 17, 'H'); c.rows(9, 13, ['X.XX.X.XXX', 'XX.X.XXX.X']); c.r(22, 12, 23, 14, 'x'); c.r(22, 18, 23, 20, 'S')
add('pager', c, 'social')
c = C('social'); c.circle(11, 11, 4, 'f', 'F'); c.circle(21, 11, 4, 'u', 'I'); c.ellipse(11, 23, 7, 6, 'J'); c.ellipse(21, 23, 7, 6, 'a'); c.r(1, 27, 30, 28, 'v') if False else None
add('people', c, 'social')
c = C('social'); c.rows(6, 4, ['....ff..ff....', '....ff..ff.ff.', 'ff..ff..ff.ff.', 'ff..ff..ff.ff.', 'ff..ffffffffff', '.ffffffffffff.', '.ffffffffffff.', '..ffffffffff..',
                                '..ffffffffFf..', '...fffffffF...', '...ffffffff...', '....ffffff....'])
for (x, y) in ((3, 9), (2, 13), (27, 6)): c.line(x, y, x + 2, y - 2, 'q')
add('wave', c, 'social')
c = C('social'); c.poly([(4, 6), (26, 6), (26, 21), (13, 21), (7, 26), (8, 21), (4, 21)], 'h'); c.r(4, 6, 26, 7, '1'); c.r(25, 6, 26, 21, 't')
for xx in (10, 15, 20): c.circle(xx, 14, 1.6, 'S')
add('chat', c, 'social')
c = C('social'); c.poly([(16, 3), (22, 10), (16, 9), (10, 10)], 'x')
for i, col in enumerate(('x', '4', 'q', 'a', '2', 'u')):
    c.ring(16, 26, 10 - i * 1.3, 11 - i * 1.3, col)
c.r(1, 27, 30, 30, 'z') if False else None
img = c.im
for y in range(27, 32):
    for x in range(32): pass
add('rainbow', c, 'social')
c = C('social'); c.r(5, 6, 26, 26, 'r'); c.r(5, 6, 26, 7, 'x'); c.r(25, 6, 26, 26, 'R'); c.r(15, 6, 16, 26, 'q')   # a book
c.r(3, 6, 5, 27, 'R'); c.r(8, 10, 13, 10, 'c'); c.r(8, 13, 12, 13, 'c'); c.r(18, 10, 23, 10, 'c'); c.r(18, 13, 22, 13, 'c'); c.r(4, 27, 26, 28, 'h')
add('book', c, 'general')
c = C('social'); c.ellipse(16, 18, 12, 8, 'g', 'G'); c.ellipse(16, 18, 12, 8, 'g', 'G'); c.poly([(5, 14), (16, 10), (27, 14), (16, 18)], 'y')
c.line(12, 16, 20, 20, 'G'); c.r(10, 4, 22, 8, 'h') if False else None; c.r(20, 5, 28, 9, 'h'); c.r(20, 5, 28, 5, '1'); c.line(16, 18, 21, 8, 'h')
add('fortune_cookie', c, 'social')
P['ce'] = (0, 0, 0)

# faces: worker moods, begging, a shocked angler
def face(name, mouth, brows=None, eyes='dots', tear=False, sweat=False, group='social'):
    c = C(group); c.circle(16, 16, 11, 'g', 'G'); c.circle(12, 11, 3, 'y')
    if eyes == 'dots': c.r(11, 12, 12, 15, 'K'); c.r(20, 12, 21, 15, 'K')
    elif eyes == 'wide': c.circle(12, 13, 2.6, 'h'); c.circle(20, 13, 2.6, 'h'); c.circle(12, 13, 1.2, 'K'); c.circle(20, 13, 1.2, 'K')
    elif eyes == 'big': c.circle(12, 14, 3, 'h'); c.circle(20, 14, 3, 'h'); c.circle(12, 15, 2, 'K'); c.circle(20, 15, 2, 'K'); c.p(11, 13, '1'); c.p(19, 13, '1')
    elif eyes == 'flat': c.r(10, 14, 13, 14, 'K'); c.r(19, 14, 22, 14, 'K')
    if brows == 'angry': c.line(9, 9, 13, 11, 'K'); c.line(23, 9, 19, 11, 'K')
    if brows == 'sad': c.line(9, 11, 13, 9, 'K'); c.line(23, 11, 19, 9, 'K')
    for (x, y) in mouth: c.p(x, y, 'K')
    if tear: c.r(9, 17, 10, 20, 'j')
    if sweat: c.r(23, 6, 24, 9, 'j'); c.p(22, 8, 'j')
    add(name, c, group)
face('face_happy', [(9, 19), (10, 20), (11, 21), (12, 21), (13, 22), (14, 22), (15, 22), (16, 22), (17, 22), (18, 22), (19, 21), (20, 21), (21, 20), (22, 19)] + [(x, 21) for x in range(12, 21)])
face('face_meh', [(x, 20) for x in range(11, 22)], eyes='flat')
face('face_annoyed', [(x, 21) for x in range(12, 21)] + [(20, 20)], eyes='flat', brows='sad')
face('face_angry', [(11, 22), (12, 21)] + [(x, 20) for x in range(13, 20)] + [(20, 21), (21, 22)], brows='angry')
face('face_grimace', [(x, 19) for x in range(10, 23)] + [(x, 23) for x in range(10, 23)] + [(10, y) for y in range(19, 24)] + [(22, y) for y in range(19, 24)] + [(x, 21) for x in range(10, 23)] + [(x, y) for x in (13, 16, 19) for y in range(19, 24)], eyes='dots', sweat=True)
face('face_shock', [(x, y) for x in range(14, 19) for y in range(19, 24) if (x - 16) ** 2 / 6 + (y - 21) ** 2 / 6 <= 1], eyes='wide')
face('face_plead', [(14, 22), (15, 21), (16, 21), (17, 21), (18, 22)], eyes='big', brows='sad')

c = C('social'); c.rows(7, 3, ['....ff..ff.......', '...fff..fff......', '...fff..fff......', '...fff..fff......', '..ffff..ffff.....', '..ffff..ffff.....', '..fffffffffff....',
                                '.ffffffffffff....', '.fffffffFffff....', '.fffffffFfffff...', '..ffffffFfffff...', '..fffffffffff....', '...fffffffff.....', '...ffffffff......',
                                '...jjjjjjjj......', '...jjjjjjjj......', '...JJJJJJJJ......'])
for (x, y) in ((4, 8), (26, 8), (5, 14), (25, 14)): c.p(x, y, 'q')
add('pray', c, 'social')
c = C('under'); c.r(3, 12, 28, 13, 'z'); c.ellipse(10, 16, 6, 4.5, 'O'); c.ellipse(22, 16, 6, 4.5, 'O'); c.r(15, 13, 17, 14, 'z')
c.line(7, 14, 10, 14, 'Z'); c.line(19, 14, 22, 14, 'Z'); c.r(1, 12, 3, 13, 'z'); c.r(28, 12, 30, 13, 'z'); add('shades', c, 'under')
c = C('wallet'); c.poly([(6, 12), (26, 12), (28, 28), (4, 28)], 'u'); c.r(6, 12, 26, 13, 'I'); c.ring(16, 12, 5, 6, 'g'); c.r(10, 6, 22, 7, 'g') if False else None
c.r(13, 9, 19, 12, 'g'); c.circle(16, 21, 2.2, 'g', 'G'); add('purse', c, 'wallet')
c = C('wallet'); c.circle(16, 14, 9, 'q', 'Q'); c.circle(13, 11, 3, 'Y'); c.r(13, 23, 19, 25, 's'); c.r(13, 23, 19, 23, 't'); c.r(14, 26, 18, 27, 'S'); c.line(16, 24, 16, 17, 'Q')
for (x0, y0, x1, y1) in ((16, 2, 16, 3), (5, 6, 6, 7), (27, 6, 26, 7), (3, 14, 4, 14), (28, 14, 29, 14)): c.line(x0, y0, x1, y1, 'q')
add('hint', c, 'general')
c = C('general'); c.ellipse(10, 16, 6, 7, 'h'); c.ellipse(22, 16, 6, 7, 'h'); c.circle(11, 17, 3, 'J'); c.circle(23, 17, 3, 'J'); c.circle(11, 17, 1.6, 'K'); c.circle(23, 17, 1.6, 'K'); c.p(10, 16, '1'); c.p(22, 16, '1')
add('eyes', c, 'general')
c = C('general'); c.circle(15, 15, 11, 'q', 'Q'); c.circle(20, 11, 10, 'v') if False else None
for y in range(32):
    for x in range(32):
        if math.hypot(x - 15, y - 15) <= 11 and math.hypot(x - 21, y - 10) <= 9: c.p(x, y, None) if False else None
c2 = C('general'); c2.circle(15, 16, 11, 'q', 'Q')
for y in range(32):
    for x in range(32):
        if math.hypot(x - 15, y - 16) <= 11 and math.hypot(x - 21, y - 11) <= 9.5: c2.im.putpixel((x, y), (13, 19, 34, 255))
c2.circle(10, 19, 1.5, 'Q'); c2.circle(13, 23, 1, 'Q'); c2.p(26, 22, 'h'); c2.p(24, 5, 'h'); c2.p(28, 9, 'i')
add('moon', c2, 'general')
c = C('general')
pts = []
for i in range(16):
    a_ = math.radians(i * 22.5); r_ = 13 if i % 2 == 0 else 7
    pts.append((16 + r_ * math.cos(a_), 16 + r_ * math.sin(a_)))
c.poly(pts, '4'); pts2 = [(16 + (x - 16) * 0.6, 16 + (y - 16) * 0.6) for (x, y) in pts]; c.poly(pts2, 'q'); c.circle(16, 16, 3, 'i')
add('boom', c, 'general')
c = C('wallet'); c.circle(16, 15, 10, 'u', 'I'); c.circle(12, 11, 3.5, 'L'); c.p(11, 10, '1'); c.r(9, 25, 23, 27, 'w'); c.r(9, 25, 23, 25, 'l'); c.r(7, 28, 25, 28, 'W')
add('crystal_ball', c, 'wallet')

# ======================================================== puzzle pieces: no frame, they sit in grids
SQ = {'sq_black': ('O', 'P', 'K'), 'sq_white': ('h', '1', 't'), 'sq_red': ('x', 'r', 'R'), 'sq_blue': ('2', 'j', '3'), 'sq_orange': ('4', 'o', '5'),
      'sq_yellow': ('q', 'y', 'Q'), 'sq_green': ('a', 'n', 'A'), 'sq_purple': ('u', 'k', 'I')}
P['P'] = (70, 70, 84)
for name, (body, light, dark) in SQ.items():
    c = C('general', bare=True); c.r(2, 2, 29, 29, body); c.r(2, 2, 29, 4, light); c.r(2, 2, 4, 29, light); c.r(27, 2, 29, 29, dark); c.r(2, 27, 29, 29, dark)
    add(name, c, 'pieces')
DOT = {'dot_black': ('O', 'P', 'K'), 'dot_red': ('x', 'r', 'R'), 'dot_blue': ('2', 'j', '3'), 'dot_yellow': ('q', 'y', 'Q'), 'dot_green': ('a', 'n', 'A')}
for name, (body, light, dark) in DOT.items():
    c = C('general', bare=True); c.circle(16, 16, 13.5, body, dark); c.circle(12, 12, 4, light); add(name, c, 'pieces')
for name, ang in (('arrow_up', -90), ('arrow_right', 0), ('arrow_down', 90), ('arrow_left', 180)):
    c = C('work'); a_ = math.radians(ang)
    def rot(x, y): return (16 + x * math.cos(a_) - y * math.sin(a_), 16 + x * math.sin(a_) + y * math.cos(a_))
    c.poly([rot(11, 0), rot(1, -9), rot(1, -4), rot(-10, -4), rot(-10, 4), rot(1, 4), rot(1, 9)], 'j'); add(name, c, 'work')


# ======================================================== second pass: redraws after the first contact sheet
c = C('casino')   # racehorse, side view, filling the frame
c.ellipse(15, 16, 9, 5, 'w', 'W'); c.poly([(21, 14), (25, 5), (28, 6), (29, 10), (25, 12), (24, 17)], 'w'); c.r(25, 4, 26, 6, 'W'); c.p(27, 8, 'K')
c.poly([(22, 8), (24, 4), (25, 9)], 'K'); c.poly([(6, 13), (2, 20), (4, 21), (7, 15)], 'K')     # mane, tail
for x in (8, 11, 18, 21): c.r(x, 20, x + 1, 27, 'W'); c.r(x, 27, x + 2, 28, 'K')
c.r(12, 7, 17, 11, 'x'); c.r(13, 4, 16, 6, 'q'); c.r(14, 12, 15, 13, 'x'); c.r(1, 29, 30, 29, 'n')
add('racehorse', c, 'casino')
c = C('casino'); c.circle(16, 16, 12, 'g', 'G'); c.ring(16, 16, 10, 10.8, 'G')   # tails: an eagle on the coin
c.poly([(5, 12), (16, 15), (27, 12), (23, 18), (16, 17), (9, 18)], 'G'); c.circle(16, 12, 2.4, 'G'); c.poly([(13, 18), (19, 18), (16, 25)], 'G'); c.p(18, 12, 'Y')
add('eagle', c, 'casino')
c = C('under'); c.circle(16, 16, 11, 'g', 'G')   # shades: on a face so they show
c.r(6, 12, 26, 13, 'O'); c.ellipse(11, 15, 5, 3.5, 'O'); c.ellipse(21, 15, 5, 3.5, 'O'); c.r(8, 13, 10, 13, 'j'); c.r(18, 13, 20, 13, 'j')
c.line(12, 22, 20, 21, 'K'); add('shades', c, 'under')
c = C('work'); c.poly([(9, 8), (14, 7), (20, 14), (24, 24), (22, 28), (16, 22), (10, 14)], 'a')   # jalapeño
c.poly([(14, 7), (20, 14), (24, 24), (22, 28), (21, 20)], 'A'); c.line(11, 9, 14, 13, 'n'); c.r(9, 4, 11, 8, 'A'); c.r(7, 4, 9, 5, 'A')
add('jalapeno', c, 'work')
def hand(c, x0, y0):   # an open palm, fingers up
    for i, h in enumerate((9, 11, 11, 10)):
        c.r(x0 + i * 4, y0 + 11 - h, x0 + i * 4 + 2, y0 + 11, 'f'); c.r(x0 + i * 4 + 2, y0 + 11 - h, x0 + i * 4 + 2, y0 + 11, 'F')
    c.r(x0, y0 + 11, x0 + 14, y0 + 19, 'f'); c.r(x0 + 14, y0 + 11, x0 + 14, y0 + 19, 'F'); c.poly([(x0, y0 + 13), (x0 - 4, y0 + 9), (x0 - 5, y0 + 11), (x0, y0 + 18)], 'f')
c = C('social'); hand(c, 10, 5); c.r(10, 25, 24, 27, 'j')
for (x0, y0, x1, y1) in ((4, 6, 6, 9), (3, 12, 6, 13), (27, 6, 25, 9), (28, 12, 26, 13)): c.line(x0, y0, x1, y1, 'q')
add('wave', c, 'social')
c = C('social')   # pray: two palms pressed together
c.poly([(15, 3), (11, 14), (9, 24), (15, 24)], 'f'); c.poly([(17, 3), (21, 14), (23, 24), (17, 24)], 'f'); c.poly([(17, 3), (21, 14), (23, 24), (21, 24)], 'F')
c.r(15, 4, 16, 24, 'F'); c.r(8, 24, 24, 28, 'j'); c.r(8, 24, 24, 24, 'L')
for (x, y) in ((5, 8), (27, 8), (4, 15), (28, 15)): c.r(x, y, x, y + 2, 'q'); c.r(x - 1, y + 1, x + 1, y + 1, 'q')
add('pray', c, 'social')
c = C('casino')   # muscle: a flexed arm
c.poly([(4, 26), (4, 18), (10, 16), (14, 18), (14, 26)], 'x'); c.r(4, 18, 14, 19, 'r')
c.poly([(12, 18), (17, 12), (19, 6), (23, 4), (25, 8), (22, 12), (20, 17), (14, 22)], 'f')
c.ellipse(17, 17, 6, 5, 'f'); c.ellipse(18, 15, 4, 3, 'f'); c.line(13, 20, 21, 18, 'F'); c.r(22, 3, 26, 6, 'f'); c.r(24, 3, 26, 5, 'F')
add('muscle', c, 'casino')
c = C('casino')   # pointer: a finger pointing right
c.r(4, 11, 13, 22, 'u'); c.r(4, 11, 13, 12, 'k'); c.r(13, 12, 27, 15, 'f'); c.r(26, 12, 27, 15, 'F'); c.r(13, 15, 20, 23, 'f'); c.r(20, 16, 20, 23, 'F')
c.r(14, 18, 19, 18, 'F'); c.r(14, 21, 19, 21, 'F'); add('pointer', c, 'casino')
c = C('social')   # rainbow: full arcs over two clouds
for i, col in enumerate(('x', '4', 'q', 'a', '2', 'u')):
    for y in range(32):
        for x in range(32):
            d = math.hypot(x - 16, y - 24)
            if y <= 24 and 12 - i * 1.6 < d <= 13.6 - i * 1.6: c.p(x, y, col)
for cx in (6, 26): c.circle(cx - 2, 24, 3.2, 'h'); c.circle(cx + 2, 24, 3.2, 'h'); c.circle(cx, 22, 3.2, 'h')
add('rainbow', c, 'social')
c = C('social')   # fortune cookie: folded crescent, a paper fortune sticking out
c.ellipse(16, 18, 11, 7, 'g', 'G'); c.poly([(16, 11), (19, 18), (16, 25), (13, 18)], 'G'); c.line(16, 12, 16, 24, 'Y')
c.poly([(17, 15), (29, 9), (30, 12), (18, 18)], 'h'); c.line(20, 14, 27, 11, 'x'); add('fortune_cookie', c, 'social')
for name, (body, light, dark) in DOT.items():   # dots: lighter shading
    c = C('general', bare=True); c.circle(16, 16, 13.5, dark); c.circle(15, 15, 12.5, body); c.circle(11, 11, 3.5, light); add(name, c, 'pieces')

c = C('general'); c.circle(16, 16, 12, 'O', 'z'); c.circle(11, 10, 3, 'Z'); c.circle(16, 15, 5.5, 'h'); c.circle(16, 15, 5.5, 'h')
c.rows(14, 11, ['.zz.', 'z..z', '.zz.', 'z..z', 'z..z', '.zz.'])
add('eightball', c, 'general')
c = C('general')   # back: a U-turn arrow
for y in range(32):
    for x in range(19, 32):
        if 5 <= math.hypot(x - 19, y - 16) <= 9: c.p(x, y, 'j')
c.r(10, 7, 19, 11, 'j'); c.r(9, 21, 19, 25, 'j'); c.poly([(11, 2), (11, 16), (3, 9)], 'j'); c.r(10, 7, 19, 7, 'L')
add('back', c, 'general')
c = C('general'); c.r(5, 5, 26, 26, '2'); c.r(5, 5, 26, 6, 'j'); c.r(25, 5, 26, 26, '3'); c.r(14, 9, 17, 12, 'h'); c.r(12, 14, 17, 15, 'h'); c.r(14, 14, 17, 22, 'h'); c.r(12, 22, 19, 23, 'h')
add('info', c, 'general')
for k, cv in I.items(): cv.im.resize((128, 128), Image.NEAREST).save(os.path.join(OUT, f'rc_{k}.png'))
# preview sheets, one per group
groups = {}
for k, g in GROUP.items(): groups.setdefault(g, []).append(k)
allnames = [k for g in groups for k in groups[g]]
cols = 10; rows_n = math.ceil(len(allnames) / cols)
sheet = Image.new('RGBA', (cols * 100 + 20, rows_n * 140 + 10), (49, 51, 56, 255)); d = ImageDraw.Draw(sheet)
for i, k in enumerate(allnames):
    t = I[k].im.resize((80, 80), Image.NEAREST); x = 10 + (i % cols) * 100; y0 = 8 + (i // cols) * 140
    sheet.paste(t, (x, y0), t); d.text((x, y0 + 84), k[:15], fill=(180, 180, 180))
    s = I[k].im.resize((128, 128), Image.NEAREST).resize((22, 22), Image.LANCZOS); sheet.paste(s, (x, y0 + 104), s)
sheet.save(os.path.join(OUT, 'preview-the-rest.png'))
print('wrote', len(I), 'emojis')
