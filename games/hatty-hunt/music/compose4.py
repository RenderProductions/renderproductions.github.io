# Hatty-Hunt music, take 3: hellish. The Hattians are hellborn (Varandia lore).
# Round theme "Hellborn": E Phrygian dominant / E minor, 168 BPM. Menu "Lullaby for the Damned": E minor, 72 BPM.
import mido, numpy as np, wave, os
SR = 44100; TPB = 480; S16 = TPB // 4; R = None
rng = np.random.default_rng(6)

# ================================================================ round theme, remastered: "Hellborn"
# E Phrygian / E minor, 168 BPM, 64 bars (~91 s) that loop:
#   Rite (4): choir chant, bell, organ swell      Riff (4): the guitar kicks in
#   A (8): the lead over E-F                      Build (4): timpani, the kick doubles
#   B (8): organ + choir, lead arpeggios on top   Breakdown (4): half time, low chugs, whispering choir
#   C (8): the floor gives way                    A+ (8): the tune again, a half step higher (F)
#   Turn (4): the tritone, back to the Riff
CH = {'E': (40, [64, 68, 71]), 'F': (41, [65, 69, 72]), 'Am': (45, [64, 69, 72]), 'B': (35, [63, 66, 71]), 'Dm': (38, [62, 65, 69]),
      'G': (43, [62, 67, 71]), 'C': (36, [64, 67, 72]), 'Em': (40, [64, 67, 71]), 'EmM7/D#': (39, [63, 67, 71]), 'Em7/D': (38, [62, 67, 71]),
      'C#o': (37, [64, 67, 70]), 'Cmaj': (36, [64, 67, 71]), 'Bb': (34, [62, 65, 70]), 'Am/A': (33, [64, 69, 72]),
      'Gb': (42, [66, 70, 73]), 'Bbm': (46, [65, 70, 73]), 'C7': (36, [64, 67, 70])}
def up(ch): return (ch[0] + 1, [n + 1 for n in ch[1]])
SECTIONS = [('rite', ['E'] * 4), ('riff', ['E', 'E', 'E', 'F']), ('A', ['E', 'F', 'E', 'F', 'E', 'F', 'Am', 'B']), ('build', ['Am', 'Am', 'B', 'B']),
            ('B', ['Am', 'Dm', 'G', 'C', 'F', 'Dm', 'B', 'B']), ('break', ['E', 'F', 'E', 'F']),
            ('C', [('Em', 'EmM7/D#'), ('Em7/D', 'C#o'), ('Cmaj', 'B'), ('Bb', 'Am/A')] * 2),
            ('A+', ['F', 'Gb', 'F', 'Gb', 'F', 'Gb', 'Bbm', 'C7']), ('turn', ['E', 'F', 'E', 'Bb'])]
FORM, SEC = [], []
for name, bars in SECTIONS:
    for c in bars: FORM.append(c); SEC.append(name)
A = [[(76,2),(77,2),(80,2),(81,2),(83,6),(R,2)], [(84,3),(83,3),(81,2),(80,4),(77,4)],
     [(76,2),(77,2),(80,2),(83,2),(88,6),(R,2)], [(89,3),(88,3),(84,2),(83,4),(81,2),(80,2)],
     [(88,2),(R,1),(88,1),(89,2),(88,2),(84,2),(83,2),(80,4)], [(81,2),(R,1),(81,1),(83,2),(81,2),(77,2),(76,2),(74,4)],
     [(72,3),(76,3),(81,2),(84,4),(83,2),(81,2)], [(83,4),(81,2),(80,2),(78,4),(75,4)]]
B = [[(76,6),(81,6),(84,4)], [(86,6),(81,6),(77,4)], [(79,6),(83,6),(86,4)], [(88,8),(84,4),(79,4)],
     [(89,6),(84,6),(81,4)], [(86,4),(89,4),(88,4),(86,4)], [(87,6),(90,6),(83,4)], [(83,8),(R,8)]]
C = [[(88,3),(87,3),(86,2),(85,3),(84,3),(83,2)], [(84,3),(83,3),(82,2),(81,8)], [(76,3),(79,3),(83,2),(88,3),(87,3),(86,2)],
     [(85,3),(84,3),(83,2),(82,4),(81,4)], [(91,3),(90,3),(89,2),(88,3),(87,3),(86,2)], [(84,3),(86,3),(87,2),(88,8)],
     [(88,4),(87,4),(86,4),(83,4)], [(82,4),(81,4),(80,4),(83,4)]]
# the chant: low choir, Phrygian, half notes
CHANT = [[(52,8),(53,8)], [(55,8),(53,8)], [(52,8),(56,8)], [(57,6),(56,2),(53,4),(52,4)]]
ACC = [0, 3, 6, 8, 11, 14]
def start_of(name): return SEC.index(name)
def theme():
    lead, organ, choir, gtr, bass, bells, timp, drums, arp = [], [], [], [], [], [], [], [], []
    def mel(dst, bars, start, vel, k=.9, shift=0):
        for i, bar in enumerate(bars):
            t = (start + i) * 16
            for p, d in bar:
                if p is not None: dst.append((t, d * k, p + shift, vel))
                t += d
    mel(lead, A, start_of('A'), 108); mel(organ, B, start_of('B'), 96, .97); mel(lead, C, start_of('C'), 108)
    mel(lead, A, start_of('A+'), 112, .9, 1)
    mel(choir, CHANT, start_of('rite'), 70, .98)
    for b, ch in enumerate(FORM):
        sec = SEC[b]; halves = ch if isinstance(ch, tuple) else (ch,); t = b * 16
        for h, name in enumerate(halves):
            root, tones = CH[name]; span = 16 // len(halves); t0 = t + h * span
            r = root + 12 if root < 38 else root
            if sec == 'rite':
                if b % 2 == 0:
                    for n in tones: organ.append((t0, 31.8, n - 12, 40 + b * 8))     # the swell
                continue
            if sec == 'break':                                   # half time: one chug on the beat, low
                for s in (0, 6, 8):
                    for n in (r - 12 if r - 12 >= 28 else r, r - 5 if r - 12 >= 28 else r + 7): gtr.append((t0 + s, 1.6, n, 118))
                for n in tones: choir.append((t0, span - .1, n - 12, 45))
                bass.append((t0, 6, root - 12 if root - 12 >= 28 else root, 115)); bass.append((t0 + 8, 6, root - 12 if root - 12 >= 28 else root, 105))
                continue
            for s in range(span):                                # chug: 16ths, 3-3-2 accents ring, the rest palm-muted
                acc = (s % 16) in ACC
                for n in (r, r + 7, r + 12) if acc else (r, r + 7):
                    gtr.append((t0 + s, .9 if acc else .45, n, 112 if acc else 70))
            for e in range(span // 2): bass.append((t0 + e * 2, 1.7, root, 112 if e % 2 == 0 else 96))
            if sec in ('B', 'turn', 'build'):
                for n in tones: organ.append((t0, span - .1, n - 12, 70))
            if sec in ('B', 'C', 'turn', 'A+'):
                for n in tones: choir.append((t0, span - .1, n, 58 if sec != 'turn' else 72))
            if sec == 'C':
                for s in (3, 6) if span == 8 else (3, 6, 11, 14):
                    for n in tones: organ.append((t0 + s, 1, n, 80))
            if sec == 'B':                                       # the lead spins arpeggios over the organ
                fig = [tones[0] + 12, tones[1] + 12, tones[2] + 12, tones[1] + 12]
                for s in range(0, span, 2): arp.append((t0 + s, 1.6, fig[(s // 2) % 4], 70))
        # bells: the toll at each section; timpani under the rite, the build and every turn
        if b == 0 or SEC[b] != SEC[b - 1]: bells += [(t, 8, 76, 100), (t, 8, 64, 90)]
        if sec == 'rite': bells += [(t + 8, 8, 64, 70)]; timp += [(t, 6, 40, 90)]
        if sec == 'build': timp += [(t + s, .5, 45 if b < start_of('build') + 2 else 47, 60 + s * 4 + (b - start_of('build')) * 6) for s in range(16)]
        if sec == 'turn' and b == len(FORM) - 1: bells += [(t, 8, 70, 100), (t, 8, 58, 90)]
        if b + 1 < len(FORM) and SEC[b + 1] != sec and sec not in ('rite', 'build'): timp += [(t + s, .5, 40, 70 + s * 3) for s in range(8, 16)]
        # drums
        if sec == 'rite': continue
        if sec == 'riff': kicks = [0, 8]
        elif sec in ('B', 'build'): kicks = list(range(0, 16, 2)) if sec == 'B' else list(range(0, 16, 4 if b < start_of('build') + 2 else 2))
        elif sec == 'break': kicks = [0, 6]
        elif sec == 'turn': kicks = list(range(0, 16, 2)) if b < len(FORM) - 2 else list(range(16))
        else: kicks = [0, 3, 8, 11]
        for k in kicks: drums.append((t + k, .5, 36, 118))
        snares = (8,) if sec == 'break' else (4, 12)
        if sec != 'riff' or b >= start_of('riff') + 2:
            for s in snares: drums.append((t + s, .5, 38, 110))
        if sec != 'break':
            hat = 51 if sec in ('B', 'A+') else 42
            for e in range(0, 16, 2): drums.append((t + e, .3, hat, 72 if e % 4 else 88))
        if b == 0 or SEC[b] != SEC[b - 1]: drums.append((t, 4, 49, 110))
        if b + 1 < len(FORM) and SEC[b + 1] != sec and sec in ('A', 'B', 'C', 'A+'):
            for s, v in ((10, 90), (12, 100), (13, 95), (14, 110), (15, 120)): drums.append((t + s, .4, 38, v))
    return {'Lead (saw)': (0, 81, lead + arp), 'Church organ': (1, 19, organ), 'Choir': (2, 52, choir), 'Distortion guitar': (3, 30, gtr),
            'Bass': (4, 34, bass), 'Tubular bells': (5, 14, bells), 'Timpani': (6, 47, timp), 'Drums': (9, 0, drums)}, len(FORM) * 16, 168

# ================================================================ jingles
def clear():
    # an organ "A-men" (iv -> I) with bells: the chapel answering the hunt
    organ = [(0, 7.6, n, 92) for n in (45, 57, 60, 64, 69)] + [(8, 15.5, n, 100) for n in (40, 52, 56, 59, 64, 68)]
    choir = [(0, 7.6, n, 70) for n in (60, 64, 69)] + [(8, 15.5, n, 80) for n in (59, 64, 68)]
    bells = [(8, 16, 76, 110), (8, 16, 64, 100), (12, 12, 71, 80)]
    timp = [(0, 2, 45, 90), (8, 4, 40, 110)]
    drums = [(8, 4, 49, 100)]
    return {'Church organ': (0, 19, organ), 'Choir': (1, 52, choir), 'Tubular bells': (2, 14, bells), 'Timpani': (3, 47, timp), 'Drums': (9, 0, drums)}, 24, 100
def over():
    # the floor gives way: the organ falls by half steps onto a tritone, the bell tolls once more
    organ, choir = [], []
    for i, root in enumerate((52, 51, 50, 49)):
        for n in (root, root + 3, root + 6): organ.append((i * 4, 3.8, n, 90)); choir.append((i * 4, 3.8, n + 12, 64))
    for n in (40, 46, 52, 58): organ.append((16, 22, n, 105))        # E and B-flat: the devil's interval
    choir += [(16, 22, n, 70) for n in (64, 70)]
    bells = [(16, 22, 52, 110), (16, 22, 40, 100)]
    timp = [(16, 6, 40, 120), (0, 1, 40, 70)]
    return {'Church organ': (0, 19, organ), 'Choir': (1, 52, choir), 'Tubular bells': (2, 14, bells), 'Timpani': (3, 47, timp)}, 40, 96

# ================================================================ menu: a hymn on church organ
# Soprano line with one chord per note (quarters; 2 = half, 4 = whole), then alto/tenor/bass are voiced
# automatically with smooth voice leading. Ends E minor -> E major, then the "A-men" (iv -> I).
TONES = {'Em': [4, 7, 11], 'D': [2, 6, 9], 'C': [0, 4, 7], 'Am': [9, 0, 4], 'G': [7, 11, 2], 'Bm': [11, 2, 6], 'B7': [11, 3, 6, 9],
         'B': [11, 3, 6], 'D7': [2, 6, 9, 0], 'E': [4, 8, 11]}
HYMN = [  # (soprano, beats, chord)
 (64,1,'Em'),(66,1,'D'),(67,1,'C'),(69,1,'Am'),   (71,2,'G'),(69,1,'D'),(67,1,'Em'),   (66,1,'Bm'),(67,1,'C'),(69,1,'D'),(66,1,'B7'),   (64,4,'Em'),
 (67,1,'Em'),(69,1,'D'),(71,1,'G'),(72,1,'Am'),   (71,2,'Em'),(69,2,'D'),               (67,1,'C'),(66,1,'D'),(64,1,'Am'),(66,1,'D7'),   (67,4,'G'),
 (71,1,'Em'),(72,1,'Am'),(71,1,'G'),(69,1,'Am'),  (67,2,'C'),(66,2,'B'),                (64,1,'Am'),(66,1,'B'),(67,1,'Em'),(63,1,'B7'),  (66,4,'B'),
 (64,1,'Em'),(66,1,'D'),(67,1,'C'),(69,1,'D'),    (71,2,'G'),(72,1,'Am'),(71,1,'Em'),   (69,1,'D'),(67,1,'C'),(66,2,'B7'),               (64,4,'E'),
 (69,4,'Am'), (68,4,'E')]   # A - men
def voices():
    out = []; prev = (40, 55, 60)
    for sop, beats, ch in HYMN:
        pcs = TONES[ch]; root = pcs[0]
        bass = min((n for n in range(36, 53) if n % 12 == root), key=lambda n: abs(n - prev[0]))
        def cands(lo, hi): return [n for n in range(lo, hi + 1) if n % 12 in pcs]
        best = None
        for ten in cands(48, 64):
            for alt in cands(55, 70):
                if not (bass < ten < alt < sop): continue
                have = {bass % 12, ten % 12, alt % 12, sop % 12}
                miss = sum(1 for pc in pcs[:3] if pc not in have)            # every chord tone, the third above all
                cost = abs(ten - prev[1]) + abs(alt - prev[2]) + 6 * miss + (8 if pcs[1] not in have else 0) + (3 if alt - ten > 12 else 0)
                if best is None or cost < best[0]: best = (cost, ten, alt)
        _, ten, alt = best
        out.append((beats, bass, ten, alt, sop)); prev = (bass, ten, alt)
    return out
def menu():
    organ, pedal, choir, bells = [], [], [], []
    t = 0
    for i, (beats, bass, ten, alt, sop) in enumerate(voices()):
        d = beats * 4
        for n, v in ((sop, 88), (alt, 72), (ten, 72), (bass, 80)): organ.append((t, d - .3, n, v))
        pedal.append((t, d - .3, bass - 12, 80))
        for n in (sop, alt, ten): choir.append((t, d - .2, n, 40))
        t += d
    total = t
    bells += [(0, 16, 52, 95), (0, 16, 40, 80), (64 * 2, 16, 52, 90), (64 * 2, 16, 40, 75)]   # the toll at the top of each half
    return {'Church organ': (0, 19, organ), 'Organ pedal': (1, 19, pedal), 'Choir (soft)': (2, 52, choir), 'Tubular bells': (3, 14, bells)}, total, 72

def save_mid(path, tracks, length, bpm):
    mid = mido.MidiFile(ticks_per_beat=TPB); meta = mido.MidiTrack(); mid.tracks.append(meta)
    meta.append(mido.MetaMessage('track_name', name=os.path.basename(path)[:-4], time=0))
    meta.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(bpm), time=0))
    meta.append(mido.MetaMessage('time_signature', numerator=4, denominator=4, time=0))
    for tn, (ch, prog, notes) in tracks.items():
        tr = mido.MidiTrack(); mid.tracks.append(tr)
        tr.append(mido.MetaMessage('track_name', name=tn, time=0))
        if ch != 9: tr.append(mido.Message('program_change', channel=ch, program=prog, time=0))
        ev = []
        for s, d, p, v in notes: v = max(1, min(127, int(v))); ev += [(round(s * S16), 1, p, v), (round((s + d) * S16), 0, p, 0)]
        ev.sort(key=lambda e: (e[0], e[1])); now = 0
        for t, on, p, v in ev:
            tr.append(mido.Message('note_on' if on else 'note_off', channel=ch, note=p, velocity=v, time=t - now)); now = t
        tr.append(mido.MetaMessage('end_of_track', time=max(0, length * S16 - now)))
    mid.save(path)

# ================================================================ preview synth
def hz(p): return 440 * 2 ** ((p - 69) / 12)
def adsr(n, a, d, s, r):
    e = np.full(n, s, float); ka = max(1, min(int(a * SR), n)); e[:ka] = np.linspace(0, 1, ka)
    kd = max(1, min(int(d * SR), n - ka)); e[ka:ka + kd] = np.linspace(1, s, kd)
    kr = max(1, min(int(r * SR), n)); e[-kr:] *= np.linspace(1, 0, kr); return e
def lp(x, k): return np.convolve(x, np.ones(k) / k, 'same')
def voice(inst, p, n):
    t = np.arange(n) / SR; f = hz(p)
    if inst == 'saw':
        ph = (f * t * (1 + .003 * np.sin(2 * np.pi * 6 * t) * np.clip(t * 3, 0, 1))) % 1
        return lp(2 * ph - 1, 3) * adsr(n, .005, .1, .75, .05) * .13
    if inst == 'organ':
        w = sum(a * np.sin(2 * np.pi * f * k * t) for k, a in ((.5, .6), (1, 1), (2, .7), (3, .35), (4, .3), (6, .15)))
        return w * (1 + .08 * np.sin(2 * np.pi * 6.5 * t)) * adsr(n, .01, .02, .95, .06) * .05
    if inst == 'choir':
        w = sum(np.sin(2 * np.pi * f * (1 + dt) * t + 3 * np.sin(2 * np.pi * 5.2 * t) * .02) for dt in (-.006, 0, .007))
        w += .3 * sum(np.sin(2 * np.pi * f * 2 * (1 + dt) * t) for dt in (-.004, .005))
        return w * adsr(n, .35, .1, .9, .4) * .03
    if inst == 'gtr':
        w = np.sign(np.sin(2 * np.pi * f * t)) * .6 + (2 * ((f * 1.003 * t) % 1) - 1) * .6
        return np.tanh(lp(w, 4) * 3) * adsr(n, .002, .05, .7, .02) * .045
    if inst == 'bass':
        w = 2 * ((f * t) % 1) - 1; return lp(w, 12) * adsr(n, .003, .1, .7, .03) * .3
    if inst == 'bell':
        w = sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * dcy) for k, a, dcy in ((1, 1, 1.2), (2.76, .5, 2.5), (5.4, .3, 4), (8.93, .2, 6)))
        return w * adsr(n, .001, 0, 1, .2) * .14
    if inst == 'timp':
        w = np.sin(2 * np.pi * f * t * (1 + .05 * np.exp(-t * 10))) * np.exp(-t * 3) + rng.uniform(-1, 1, n) * np.exp(-t * 40) * .3
        return w * adsr(n, .002, 0, 1, .1) * .45
    if inst == 'box':
        w = np.sin(2 * np.pi * f * t) + .25 * np.sin(2 * np.pi * f * 4.01 * t) * np.exp(-t * 6)
        return w * np.exp(-t * 2.2) * adsr(n, .002, 0, 1, .3) * .2
    if inst == 'piano':
        w = sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * (1.2 + k * .9)) for k, a in ((1, 1), (2, .45), (3, .22), (4, .1)))
        return w * adsr(n, .004, 0, 1, .25) * .16
def drum(p, g):
    if p == 36: k = int(.18 * SR); t = np.arange(k) / SR; return (np.sin(2 * np.pi * (95 * t - 220 * t * t)) + rng.uniform(-1, 1, k) * np.exp(-t * 300) * .4) * np.exp(-t * 18) * .8 * g
    if p == 38: k = int(.2 * SR); t = np.arange(k) / SR; return (rng.uniform(-1, 1, k) * .9 + .4 * np.sin(2 * np.pi * 185 * t)) * np.exp(-t * 20) * .5 * g
    if p == 49: k = int(1.3 * SR); t = np.arange(k) / SR; return np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-t * 3) * .25 * g
    if p == 51: k = int(.35 * SR); t = np.arange(k) / SR; return (np.diff(rng.uniform(-1, 1, k), prepend=0) * .5 + .3 * np.sin(2 * np.pi * 3100 * t)) * np.exp(-t * 9) * .12 * g
    k = int(.045 * SR); return np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-np.arange(k) / SR * 80) * .15 * g
INST = {'Lead (saw)': 'saw', 'Church organ': 'organ', 'Organ pedal': 'organ', 'Choir': 'choir', 'Distortion guitar': 'gtr', 'Bass': 'bass', 'Tubular bells': 'bell',
        'Timpani': 'timp', 'Music box': 'box', 'Piano': 'piano', 'Choir (soft)': 'choir'}
def render(tracks, length, bpm):
    s16 = 60 / bpm / 4; out = np.zeros(int(length * s16 * SR) + 3 * SR)
    for tn, (ch, prog, notes) in tracks.items():
        for s, d, p, v in notes:
            st = int(s * s16 * SR); g = v / 127
            tail = .3 if INST.get(tn) in ('piano', 'box', 'bell', 'choir') else 0
            w = drum(p, g) if ch == 9 else voice(INST[tn], p, int((d * s16 + tail) * SR)) * g
            e = min(len(out), st + len(w)); out[st:e] += w[:e - st]
    # a little room
    d = int(.09 * SR); wet = np.zeros_like(out)
    for k, a in ((1, .35), (2, .2), (3, .12), (5, .07)): wet[k * d:] += out[:-k * d] * a
    out = out + wet
    return out / (np.abs(out).max() / .88)
def save_wav(path, x):
    with wave.open(path, 'wb') as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((x * 32767).astype('<i2').tobytes())

os.chdir('/tmp/music')
for name, fn in (('hatty-hellborn', theme), ('hatty-chapel', menu), ('hatty-clear', clear), ('hatty-over', over)):
    tr, L, bpm = fn(); save_mid(name + '.mid', tr, L, bpm); save_wav(name + '.wav', render(tr, L, bpm))
    print(name, round(L / 4 * 60 / bpm, 1), 's')
