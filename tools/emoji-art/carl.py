# Cardboard Carl's emoji, from his Blockbench model (carl/): a closed cardboard box head with a taped seam, sunken
# eyes, a wide smile, and his FRAGILE label across his chest. He drives Marquez's delivery truck, so he wears the
# shop's green border.
# Run: python3 tools/emoji-art/carl.py (writes to tools/emoji-art/out/, plus a preview).
import os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '_frame.py')).read())
OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
BORDER = (46, 204, 113, 255)   # the shop's green
C = {
    'c1': (226, 184, 124), 'c2': (198, 152, 94), 'c3': (160, 116, 66), 'c4': (112, 78, 42),   # cardboard, light to dark
    'in': (70, 48, 26),                                                                       # inside the box
    'ey': (14, 14, 18), 'hi': (236, 236, 240),                                                # eye sockets, the glint
    'fr': (196, 58, 52), 'lb': (232, 224, 206), 'jt': (40, 46, 66)                            # FRAGILE red, label, joints
}
im = frame()
def p(x, y, c):
    if 1 <= x < 31 and 1 <= y < 31: im.putpixel((x, y), C[c] + (255,))
def r(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): p(x, y, c)

# his shoulders and chest: a wider box, with the FRAGILE label
r(5, 25, 26, 31, 'c2'); r(5, 25, 26, 25, 'c1'); r(5, 25, 5, 31, 'c3'); r(26, 25, 26, 31, 'c3')
r(10, 27, 21, 30, 'lb'); r(10, 27, 21, 27, 'fr'); r(10, 30, 21, 30, 'fr'); r(10, 27, 10, 30, 'fr'); r(21, 27, 21, 30, 'fr')
for x in (12, 14, 16, 18, 19): p(x, 28, 'fr'); p(x, 29, 'fr')   # the letters, at this size just marks
r(14, 23, 17, 24, 'jt')                                          # his neck joint

# the box head, closed
r(7, 5, 24, 23, 'c2')
r(7, 5, 24, 5, 'c1'); r(7, 5, 7, 23, 'c1')                       # lit edges
r(24, 6, 24, 23, 'c4'); r(8, 23, 24, 23, 'c4')                   # shaded edges
r(8, 22, 23, 22, 'c3')
r(8, 7, 23, 7, 'c3')                                              # where the lid folds down
r(15, 5, 16, 7, 'lb')                                             # a strip of tape over the seam
# sunken eyes with a glint, and his smile
r(10, 10, 14, 15, 'ey'); r(17, 10, 21, 15, 'ey')
p(12, 11, 'hi'); p(19, 11, 'hi')
p(9, 17, 'ey'); r(10, 18, 21, 18, 'ey'); p(22, 17, 'ey'); r(11, 19, 20, 19, 'ey')

big = im.resize((128, 128), Image.NEAREST)
big.save(os.path.join(OUT, 'rc_carl.png'))
sheet = Image.new('RGBA', (300, 170), (49, 51, 56, 255))
sheet.paste(big, (15, 15), big)
for i, s in enumerate((22, 32, 48)):
    t = big.resize((s, s), Image.LANCZOS); sheet.paste(t, (170, 15 + i * 52), t)
sheet.save(os.path.join(OUT, 'preview-carl.png'))
print('wrote rc_carl')
