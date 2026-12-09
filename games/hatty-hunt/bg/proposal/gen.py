import random, math
W, H = 2000, 900          # wider than the 1600 view, so layers can slide
GROUND = 810              # screen y of the ground top in the game (900 - 90)
def svg(body, w=W, h=H):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><g stroke-width="2" stroke-linejoin="miter" stroke-linecap="round" fill-rule="nonzero">{body}</g></svg>'
def poly(pts, fill, stroke):
    return f'<path d="M{" L".join(f"{x:.1f},{y:.1f}" for x,y in pts)}z" fill="{fill}" stroke="{stroke}"/>'

# 1. sky: gradient, an angular sun, flat clouds
def sky():
    r = random.Random(1)
    b = ['<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fbde6"/><stop offset=".7" stop-color="#bfe2f5"/><stop offset="1" stop-color="#e4f4fb"/></linearGradient></defs>',
         f'<rect width="{W}" height="{H}" fill="url(#g)" stroke="none"/>']
    cx, cy, R = 1180, 150, 62
    b.append(poly([(cx + R * 1.25 * math.cos(a), cy + R * 1.25 * math.sin(a)) for a in [i * math.pi / 8 for i in range(16)]], '#fff6c2', '#f2d77a'))
    b.append(poly([(cx + R * math.cos(a + .2), cy + R * math.sin(a + .2)) for a in [i * math.pi / 4 for i in range(8)]], '#ffe98a', '#e8c24e'))
    for x, y, s in [(180, 150, 1.1), (620, 90, .8), (980, 210, 1.3), (1760, 120, .9), (1250, 330, .7), (400, 330, .6)]:
        pts = [(-90, 0), (-70, -22), (-38, -26), (-22, -52), (12, -58), (34, -34), (64, -40), (92, -14), (96, 0)]
        b.append(poly([(x + px * s, y + py * s) for px, py in pts], '#ffffff', '#b7d5e8'))
    return svg(''.join(b))

# 2. mountains far away, hazy purple with snow
def mountains():
    r = random.Random(2); b = []
    for layer, (base, fill, stroke, hmin, hmax) in enumerate([(GROUND - 160, '#b7bddb', '#9aa1c4', 180, 330), (GROUND - 110, '#a1a8cc', '#8288b0', 120, 250)]):
        x = -60
        while x < W + 60:
            w = r.uniform(220, 380); h = r.uniform(hmin, hmax); peak = x + w * r.uniform(.4, .6)
            pts = [(x, base + 120), (x + w * .15, base - h * .35), (peak - w * .08, base - h * .9), (peak, base - h), (peak + w * .12, base - h * .78), (x + w * .85, base - h * .3), (x + w, base + 120)]
            b.append(poly(pts, fill, stroke))
            if layer == 0 or h > 200:   # snow caps
                b.append(poly([(peak - w * .08, base - h * .9), (peak, base - h), (peak + w * .12, base - h * .78), (peak + w * .07, base - h * .7), (peak + w * .02, base - h * .8), (peak - w * .04, base - h * .72)], '#f2f4ff', '#c5cae6'))
            x += w * r.uniform(.55, .75)
    return svg(''.join(b))

# 3. the city, in the style of the placeholder: grey blocks, purple windows
def city():
    r = random.Random(3); b = []; x = -20
    while x < W:
        w = r.choice([70, 90, 110, 130]); h = r.uniform(160, 380); top = GROUND - 40 - h
        b.append(f'<rect x="{x}" y="{top:.0f}" width="{w}" height="{h + 60:.0f}" fill="#aaa6b8" stroke="#8a8698"/>')
        if r.random() < .3: b.append(f'<path d="M{x + w / 2},{top} V{top - r.uniform(20, 50):.0f}" stroke="#8a8698" fill="none"/>')
        cols = max(2, int((w - 8) // 28)); ww = (w - 8 - (cols - 1) * 5) / cols
        y = top + 8
        while y < GROUND - 30:
            for c in range(cols):
                lit = r.random() < .12
                b.append(f'<rect x="{x + 4 + c * (ww + 5):.1f}" y="{y:.0f}" width="{ww:.1f}" height="22" fill="{"#d8c8ff" if lit else "#6a4fb8"}" stroke="#8a8698"/>')
            y += 30
        x += w + r.choice([0, 10, 30, 60])
    return svg(''.join(b))

# 4. hills
def hills():
    r = random.Random(4); b = []
    for base, fill, stroke, amp in [(GROUND - 70, '#4fa35f', '#2e7a40', 70), (GROUND - 20, '#3b9150', '#246b37', 50)]:
        pts = [(-20, H)]; x = -20
        while x < W + 40:
            pts.append((x, base - r.uniform(0, amp))); x += r.uniform(90, 170)
        pts.append((W + 40, H))
        b.append(poly(pts, fill, stroke))
    return svg(''.join(b))

# 5. the forest: the placeholder's pine, many sizes
CANOPY = 'M0,0 l25,69 l-12,-10 l37,96 l-17,14 l-51,8 l-53,-14 l-13,-19 l50,-84 l-18,7 l43,-88z'
TRUNK = 'M-25,120 l-14,89 l23,8 l27,-6 l-11,-91z'
def forest():
    r = random.Random(5); b = []
    for row, (base, sc, shade) in enumerate([(GROUND - 120, .75, ('#2a7d3b', '#174d23')), (GROUND - 60, .95, ('#217632', '#13451d')), (GROUND + 10, 1.15, ('#1b6a2c', '#0f3d19'))]):
        x = -40 + row * 30
        while x < W + 40:
            s = sc * r.uniform(.85, 1.15); y = base - 215 * s
            b.append(f'<g transform="translate({x:.0f},{y:.0f}) scale({s:.2f})"><path d="{TRUNK}" fill="#7e6023" stroke="#453413"/><path d="{CANOPY}" fill="{shade[0]}" stroke="{shade[1]}"/></g>')
            x += r.uniform(55, 95) * sc
    return svg(''.join(b))

# 6. cliffs: rock faces behind the side ledges, so the scene steps up to them
def cliffs():
    b = []
    def side(m):
        f = (lambda x: x) if m == 0 else (lambda x: W - x)
        ox = (W - 1600) / 2   # the 1600 view sits in the middle of the 2000 layer
        pts = [(0, H), (0, 0), (ox + 360, 0), (ox + 360, 120), (ox + 330, 160), (ox + 380, 240), (ox + 350, 300), (ox + 420, 380), (ox + 400, 470), (ox + 470, 560), (ox + 450, 640), (ox + 520, 720), (ox + 500, H)]
        b.append(poly([(f(x), y) for x, y in pts], '#4a3a1d', '#2a2010'))
        # strata and cracks
        for y0 in [150, 290, 430, 580, 720]:
            b.append(f'<path d="M{f(0)},{y0} L{f(ox + 250)},{y0 + 14} L{f(ox + 330)},{y0 + 4}" fill="none" stroke="#33280f"/>')
        # moss tufts down the face
        for x, y in [(ox + 360, 120), (ox + 380, 240), (ox + 420, 380), (ox + 470, 560), (ox + 520, 720)]:
            b.append(poly([(f(x - 40), y), (f(x - 30), y - 14), (f(x - 18), y - 6), (f(x - 6), y - 18), (f(x + 4), y)], '#1c5a2a', '#0f3318'))
    side(0); side(1)
    return svg(''.join(b))

for name, fn in [('1-sky', sky), ('2-mountains', mountains), ('3-city', city), ('4-hills', hills), ('5-forest', forest), ('6-cliffs', cliffs)]:
    open(f'/tmp/plx/{name}.svg', 'w').write(fn())
print('ok')
