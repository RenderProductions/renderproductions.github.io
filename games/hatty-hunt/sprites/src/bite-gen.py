# The Bite: a Hattian latched onto the screen, face torn open into the summon jaws, with rows of teeth going
# down its throat. Same style as the user's summon frames: white head, black outline, #e9ffa1 teeth, black
# eyes at the sides, #0d0d0d shins, #202020 feet. Drawn big (shown close up), so the outline is 4px.
import math
W, H = 260, 300; CX, CY, R = 130, 128, 100; SW = 4
def f(v): return f'{v:.1f}'
def pt(a): return (CX + R * math.cos(math.radians(a)), CY + R * math.sin(math.radians(a)))
def teeth(p0, p1, inside, n, size, fill):
    # a zigzag of triangles along the edge p0->p1, each pointing straight off the edge toward the side `inside` is on
    ex, ey = p1[0] - p0[0], p1[1] - p0[1]; L = math.hypot(ex, ey) or 1
    nx, ny = -ey / L, ex / L
    if (inside[0] - p0[0]) * nx + (inside[1] - p0[1]) * ny < 0: nx, ny = -nx, -ny
    out = [p0]
    for i in range(n):
        a = (p0[0] + ex * i / n, p0[1] + ey * i / n); b = (p0[0] + ex * (i + 1) / n, p0[1] + ey * (i + 1) / n)
        m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); sz = size * (1 - .35 * i / n)   # smaller toward the hinge
        out.append((m[0] + nx * sz, m[1] + ny * sz)); out.append(b)
    return f'<path d="M{" L".join(f"{f(x)},{f(y)}" for x, y in out)}z" fill="{fill}" stroke="#000" stroke-width="{SW * .6}" stroke-linejoin="miter"/>'
def legs(swing):
    out = ''
    for side in (-1, 1):
        hx = CX + side * 34; ax = hx + side * (8 + swing * side * 6); ay = 262
        out += (f'<path d="M{f(hx - 13)},200 L{f(hx + 13)},200 L{f(ax + 10)},{ay} L{f(ax - 10)},{ay}z" fill="#0d0d0d" stroke="#000" stroke-width="{SW}"/>')
        x, y, s = ax + side * 3, ay + 18, 2.1
        out += (f'<path transform="translate({f(x)},{f(y)}) rotate({f(side * (10 + swing * 8))}) scale({s})" '
                f'd="M-15,0 C-14,-12 -6,-19 0,-19 C7,-19 15,-10 15,0 C8,2.2 -8,2.2 -15,0z" fill="#202020" stroke="#000" stroke-width="{SW / s:.2f}"/>')
    return out
def frame(open_deg, depth, sq=1.0, eyes='round', swing=0, shake=0):
    # the split: a V from the top of the head down to `depth` below the centre; open_deg = how wide the lips sit
    tl, tr = pt(-90 - open_deg), pt(-90 + open_deg)
    bot = (CX, CY + depth)
    head = (f'<path d="M{f(tl[0])},{f(tl[1])} L{f(bot[0])},{f(bot[1])} L{f(tr[0])},{f(tr[1])} '
            f'A{R},{R} 0 1 1 {f(tl[0])},{f(tl[1])}z" fill="#fff" stroke="#000" stroke-width="{SW}" stroke-linejoin="miter"/>')
    body = ''
    if open_deg > 6:
        # the throat, with two more rows of teeth further down it
        throat = f'<path d="M{f(tl[0])},{f(tl[1])} L{f(bot[0])},{f(bot[1])} L{f(tr[0])},{f(tr[1])} Q{CX},{f(min(tl[1], tr[1]) - 18)} {f(tl[0])},{f(tl[1])}z" fill="#2a0508" stroke="none"/>'
        mid = (CX, (tl[1] + bot[1]) / 2 - 6)
        inner = ''
        for k, (shrink, size, col, n) in enumerate(((.66, 14, '#c3d383', 7), (.4, 10, '#97a562', 6), (.2, 7, '#6f7a47', 4))):
            l0 = (CX + (tl[0] - CX) * shrink, tl[1] + (bot[1] - tl[1]) * (1 - shrink) * .5)
            r0 = (CX + (tr[0] - CX) * shrink, tr[1] + (bot[1] - tr[1]) * (1 - shrink) * .5)
            b0 = (CX, bot[1] - (bot[1] - tl[1]) * (1 - shrink) * .25)
            inner += teeth(l0, b0, (CX, l0[1]), n, size, col) + teeth(r0, b0, (CX, r0[1]), n, size, col)
        lips = teeth(tl, bot, (CX, tl[1]), 8, 22, '#e9ffa1') + teeth(tr, bot, (CX, tr[1]), 8, 22, '#e9ffa1')
        body = throat + inner + lips
    else:
        # clamped shut: the two rows of teeth lock together down the seam
        body = teeth(tl, bot, (CX + 30, CY), 7, 11, '#e9ffa1') + teeth(tr, bot, (CX - 30, CY), 7, 11, '#e9ffa1')
    # eyes out at the sides, like the summon
    ex, ey = 74, 26
    if eyes == 'round':
        e = ''.join(f'<ellipse cx="{f(CX + s * ex)}" cy="{f(CY + ey)}" rx="15" ry="14" fill="#000"/>' for s in (-1, 1))
    else:   # squeezed shut while it chomps: > <
        e = ''
        for sd in (-1, 1):
            x, y = CX + sd * ex, CY + ey
            e += (f'<path d="M{f(x + sd * 13)},{f(y - 9)} L{f(x - sd * 11)},{f(y)} L{f(x + sd * 13)},{f(y + 9)}" '
                  f'fill="none" stroke="#000" stroke-width="{SW + 1}" stroke-linecap="round" stroke-linejoin="round"/>')
    g = f'<g transform="translate({f(CX + shake)},{CY}) scale({f(sq)},{f(2 - sq)}) translate({-CX},{-CY})">{head}{body}{e}</g>'
    return f'<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0,0,{W},{H}">{legs(swing)}{g}</svg>'
F = {
  'bite1': frame(56, 62, 1.0, 'round', 0),          # lunge: torn wide open
  'bite2': frame(3, 62, 1.07, 'shut', .6, 0),       # chomp: clamped shut, squashed wide
  'bite3': frame(32, 56, 1.02, 'round', -.6, 3),    # gnaw: half open, shaking
}
for n, svg in F.items(): open(f'/tmp/bite/{n}.svg', 'w').write(svg)
print('ok')
