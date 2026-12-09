# Front-facing charge run for the Hattian, in the user's Scratch style (2px black outlines, white head,
# #0d0d0d shins, #202020 feet). Frames: charge1-3 (left leg up), charge4-6 (right leg up), chargeIdle (both down).
W, H = 76, 96
HX, HY, HR = 38, 31, 28.5
def f(v): return f'{v:.2f}'
def shin(hx, ax, ay, w_top=12, w_bot=9, top=50):
    return (f'<path d="M{f(hx - w_top/2)},{f(top)} L{f(hx + w_top/2)},{f(top)} L{f(ax + w_bot/2)},{f(ay)} L{f(ax - w_bot/2)},{f(ay)}z" '
            'fill="#0d0d0d" stroke="#000" stroke-width="2" stroke-linejoin="miter" stroke-linecap="round"/>')
def foot(x, y, s, tilt=0):
    # the mound-shaped foot from the Notice pose; s > 1 = closer to the viewer
    d = (f'M{f(-15)},0 C{f(-14)},{f(-12)} {f(-6)},{f(-19)} 0,{f(-19)} C{f(7)},{f(-19)} {f(15)},{f(-10)} {f(15)},0 '
         f'C{f(8)},{f(2.2)} {f(-8)},{f(2.2)} {f(-15)},0z')
    return (f'<path transform="translate({f(x)},{f(y)}) rotate({f(tilt)}) scale({f(s)})" d="{d}" fill="#202020" '
            'stroke="#000" stroke-width="{0}" stroke-linejoin="miter"/>').replace('{0}', f(2 / s))
def sole(x, y, s):
    # a raised foot seen from the front: the sole toward us
    return (f'<ellipse cx="{f(x)}" cy="{f(y)}" rx="{f(13 * s)}" ry="{f(9.5 * s)}" fill="#202020" stroke="#000" stroke-width="2"/>'
            f'<path d="M{f(x - 7 * s)},{f(y + 2 * s)} Q{f(x)},{f(y + 6 * s)} {f(x + 7 * s)},{f(y + 2 * s)}" stroke="#000" stroke-width="1.5" fill="none"/>')
def leg(side, phase):
    # phase 0 = planted, 1 = knee up, foot thrust toward the viewer
    hx = HX - 11 if side < 0 else HX + 11
    if phase < .2:
        ax = hx + side * 3; ay = 80
        return shin(hx, ax, ay - 2) + foot(ax + side * 2, ay + 7, 1.0)
    ax = hx - side * 2 * phase; ay = 80 - 12 * phase
    s = 1 + .3 * phase
    return shin(hx, ax, ay - 4, 12, 10, 58 - 3 * phase) + (sole(ax, ay + 2, s) if phase > .6 else foot(ax, ay + 7, s, 0))
def face():
    return ('<circle cx="{0}" cy="{1}" r="{2}" fill="#fff" stroke="#000" stroke-width="2"/>'.format(HX, HY, HR) +
            # eyes: big and black, angled brows: the hunter, not the hunted
            f'<circle cx="{HX-11}" cy="{HY+1}" r="6.6" fill="#000"/><circle cx="{HX+11}" cy="{HY+1}" r="6.6" fill="#000"/>'
            f'<path d="M{HX-22},{HY-12} L{HX-6},{HY-6}" stroke="#000" stroke-width="3" stroke-linecap="round" fill="none"/>'
            f'<path d="M{HX+22},{HY-12} L{HX+6},{HY-6}" stroke="#000" stroke-width="3" stroke-linecap="round" fill="none"/>'
            # gritted jagged mouth: the bite is behind it
            f'<path d="M{HX-9},{HY+15} l3,-3 l3,3 l3,-3 l3,3 l3,-3 l3,3" stroke="#000" stroke-width="2" stroke-linejoin="miter" fill="none"/>')
def frame(lp, rp, shift=0):
    up = max(lp, rp)
    planted = leg(-1, lp) if lp < rp else leg(1, rp)
    lifted = leg(-1, lp) if lp > rp else (leg(1, rp) if rp > lp else '')
    if lp == rp: planted = leg(-1, 0) + leg(1, 0)
    head = f'<g transform="translate({f(shift)},{f(-up * 3)})">{face()}</g>'
    # the planted leg is behind the head, the raised one comes in front of it
    return (f'<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0,0,{W},{H}">'
            + planted + head + lifted + '</svg>')
frames = {
  'charge1': (0.45, 0, -1), 'charge2': (1, 0, -2), 'charge3': (0.4, 0, -1), 'chargeIdle': (0, 0, 0),
  'charge4': (0, 0.45, 1), 'charge5': (0, 1, 2), 'charge6': (0, 0.4, 1)}
for n, (lp, rp, sh) in frames.items():
    open(f'/tmp/front/{n}.svg', 'w').write(frame(lp, rp, sh))
print('ok')
