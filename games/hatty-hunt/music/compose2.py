# Hatty-Hunt music, take 2. Original pieces "in the style of" an upbeat SNES boss theme (the round loop) and
# a slow piano menu. Saved as General MIDI (to edit) and rendered by a small synth (to preview).
import mido, numpy as np, wave, os
SR = 44100; TPB = 480; S16 = TPB // 4
rng = np.random.default_rng(3)
R = None

# ================================================================ the round theme: D minor, 168 BPM, 32 bars
CH = {  # name: (bass root, chord tones for stabs/ostinato)
 'Dm': (38, [62, 65, 69]), 'Dm/C': (36, [62, 65, 69]), 'Bb': (34, [62, 65, 70]), 'C': (36, [64, 67, 72]),
 'A': (33, [61, 64, 69]), 'Gm/Bb': (34, [62, 67, 70]), 'Bdim': (35, [62, 65, 71]), 'C#dim': (37, [64, 67, 70]), 'Eb': (39, [63, 67, 70])}
FORM = (['Dm'] * 4 +                                              # intro: groove only
        ['Dm'] * 8 +                                              # A: the tune over a pedal
        ['Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'A', 'A'] +            # B: brass
        [('Dm', 'Dm/C'), ('Bb', 'A'), ('Dm', 'Dm/C'), ('Gm/Bb', 'A'), ('Dm', 'Dm/C'), ('Bb', 'A'), ('Bb', 'Bdim'), ('C', 'C#dim')] +  # C: falling bass, then the climb
        ['Dm', 'Eb', 'Dm', 'Eb'])                                 # tension, back to the top
# melodies in 16ths: (pitch, length)
A = [[(81,2),(81,1),(79,1),(81,2),(86,4),(84,2),(81,4)], [(77,2),(79,2),(81,2),(82,4),(81,2),(79,2),(77,2)],
     [(76,2),(77,2),(79,4),(77,2),(76,2),(74,4)], [(69,3),(74,3),(77,2),(81,8)],
     [(81,2),(81,1),(79,1),(81,2),(86,4),(88,2),(89,4)], [(88,2),(86,2),(84,2),(86,4),(81,2),(77,2),(81,2)],
     [(82,3),(81,3),(79,2),(77,3),(76,3),(73,2)], [(74,12),(R,4)]]
B = [[(74,6),(77,6),(82,4)], [(76,6),(79,6),(84,4)], [(77,4),(76,2),(74,2),(81,8)], [(R,4),(81,2),(82,2),(84,4),(86,4)],
     [(89,6),(86,6),(82,4)], [(88,6),(84,6),(79,4)], [(85,4),(88,4),(93,8)], [(91,2),(89,2),(88,2),(86,2),(85,4),(81,4)]]
C = [[(86,3),(84,3),(81,2),(77,3),(81,3),(84,2)], [(82,3),(81,3),(79,2),(81,8)], [(86,3),(84,3),(81,2),(77,3),(81,3),(86,2)],
     [(88,3),(86,3),(85,2),(88,8)], [(89,3),(88,3),(86,2),(84,3),(82,3),(81,2)], [(79,3),(81,3),(82,2),(85,8)],
     [(82,4),(86,4),(83,4),(86,4)], [(84,4),(88,4),(85,4),(88,4)]]
OST = [0, 3, 6, 8, 11, 14]   # the 3-3-2 figure, twice a bar
def theme():
    lead, brass, xylo, steel, pad, bass, drums = [], [], [], [], [], [], []
    def mel(dst, bars, start, vel):
        for i, bar in enumerate(bars):
            t = (start + i) * 16
            for p, d in bar:
                if p is not None: dst.append((t, d * .9, p, vel))
                t += d
    mel(lead, A, 4, 105); mel(brass, B, 12, 100); mel(lead, C, 20, 105)
    for b, ch in enumerate(FORM):
        halves = ch if isinstance(ch, tuple) else (ch,)
        for h, name in enumerate(halves):
            root, tones = CH[name]; span = 16 // len(halves); t0 = b * 16 + h * span
            # ostinato: chord tones up and down in the 3-3-2 rhythm
            figure = [tones[2], tones[0], tones[1] + 12 if tones[1] + 12 < 80 else tones[1], tones[2], tones[0] + 12, tones[1]]
            for k, pos in enumerate(OST):
                if pos < span:
                    xylo.append((t0 + pos, 1.5, figure[k], 85)); steel.append((t0 + pos, 1.5, figure[k] - 12, 70))
            # bass: eighths, bouncing between the root and its octave
            for e in range(span // 2):
                bass.append((t0 + e * 2, 1.6, root + (12 if e % 2 else 0), 110 if e % 2 == 0 else 95))
            # pad (strings) under B and C, not under the intro or A
            if 12 <= b < 28:
                for n in tones: pad.append((t0, span - .2, n - 12, 55))
        # drums: kick 1, the "a" of 1, 3, the "a" of 3; snare 2 and 4; hats on eighths, an open hat before 1
        t = b * 16
        if b < 2: kicks = [0, 8]
        else: kicks = [0, 3, 8, 11]
        for k in kicks: drums.append((t + k, .5, 36, 118))
        if b >= 2:
            for s in (4, 12): drums.append((t + s, .5, 38, 105))
        for e in range(0, 16, 2): drums.append((t + e, .25, 42, 70 if e % 4 else 85))
        drums.append((t + 14, .5, 46, 70))
        if b in (4, 12, 20, 28): drums.append((t, 4, 49, 105))
        if b in (11, 19, 27, 31):   # fills
            for s, v in ((10, 90), (12, 100), (13, 95), (14, 110), (15, 120)): drums.append((t + s, .4, 38, v))
    return {'Lead (square)': (0, 80, lead), 'Brass': (1, 61, brass), 'Xylophone': (2, 13, xylo), 'Steel drums': (3, 114, steel),
            'Strings': (4, 48, pad), 'Slap bass': (5, 36, bass), 'Drums': (9, 0, drums)}, len(FORM) * 16, 168

# ================================================================ the menu: F major / D minor, 76 BPM, 16 bars of piano
MCH = {'Fmaj7': [41, 48, 52, 57], 'Em7b5': [40, 46, 50, 55], 'A7': [45, 52, 55, 61], 'Dm9': [38, 45, 52, 53],
       'Bbmaj7': [46, 53, 57, 62], 'Gm7': [43, 50, 53, 58], 'C7sus': [48, 55, 58, 65], 'C7': [48, 55, 58, 64], 'A7sus': [45, 52, 55, 62]}
MFORM = ['Fmaj7', ('Em7b5', 'A7'), 'Dm9', 'Bbmaj7', 'Gm7', ('C7sus', 'C7'), 'Fmaj7', ('A7sus', 'A7'),
         'Dm9', 'Bbmaj7', 'Gm7', 'A7', 'Dm9', 'Bbmaj7', ('Gm7', 'C7'), 'Fmaj7']
# the round theme's opening (A A G A D) played slowly, in eighths
MMEL = [[(81,2),(81,1),(79,1),(81,2),(86,2)], [(84,3),(82,1),(81,2),(79,2)], [(77,6),(76,1),(74,1)], [(74,4),(77,2),(81,2)],
        [(82,3),(81,1),(79,2),(77,2)], [(77,4),(79,2),(82,2)], [(81,6),(84,2)], [(76,4),(73,4)],
        [(86,4),(84,2),(81,2)], [(77,4),(81,2),(84,2)], [(82,4),(81,2),(79,2)], [(76,4),(85,4)],
        [(86,3),(88,1),(89,2),(88,2)], [(86,4),(84,2),(81,2)], [(82,2),(81,2),(79,2),(76,2)], [(77,8)]]
def menu():
    rh, lh, pad = [], [], []
    for b, bar in enumerate(MMEL):
        t = b * 16
        for p, d in bar:
            if p is not None: rh.append((t, d * 2 * .95, p, 72))
            t += d * 2
    for b, ch in enumerate(MFORM):
        halves = ch if isinstance(ch, tuple) else (ch,)
        for h, name in enumerate(halves):
            v = MCH[name]; span = 16 // len(halves); t0 = b * 16 + h * span
            order = [0, 1, 2, 3, 1, 2, 3, 2][: span // 2]
            for k, i in enumerate(order):   # broken chord in eighths, held like a sustain pedal
                lh.append((t0 + k * 2, span - k * 2, v[i] + (12 if v[i] < 43 and i else 0), 52 if k else 62))
            for n in v[1:]: pad.append((t0, span, n + 12, 30))
    return {'Piano (right hand)': (0, 0, rh), 'Piano (left hand)': (1, 0, lh), 'Strings (soft)': (2, 49, pad)}, len(MFORM) * 16, 76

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
        for s, d, p, v in notes: ev += [(round(s * S16), 1, p, v), (round((s + d) * S16), 0, p, 0)]
        ev.sort(key=lambda e: (e[0], e[1])); now = 0
        for t, on, p, v in ev:
            tr.append(mido.Message('note_on' if on else 'note_off', channel=ch, note=p, velocity=v, time=t - now)); now = t
        tr.append(mido.MetaMessage('end_of_track', time=max(0, length * S16 - now)))
    mid.save(path)

# ================================================================ preview synth
def hz(p): return 440 * 2 ** ((p - 69) / 12)
def adsr(n, a, d, s, r):
    e = np.full(n, s, float); ka, kd, kr = int(a * SR), int(d * SR), int(r * SR)
    ka = max(1, min(ka, n)); e[:ka] = np.linspace(0, 1, ka)
    kd = max(1, min(kd, n - ka)); e[ka:ka + kd] = np.linspace(1, s, kd)
    kr = max(1, min(kr, n)); e[-kr:] *= np.linspace(1, 0, kr); return e
def voice(inst, p, n):
    t = np.arange(n) / SR; f = hz(p)
    if inst == 'square': w = np.sign(np.sin(2 * np.pi * f * t)); return w * adsr(n, .003, .08, .7, .03) * .14
    if inst == 'brass':
        ph = (f * t * (1 + .002 * np.sin(2 * np.pi * 5 * t))) % 1; saw = 2 * ph - 1
        w = np.convolve(saw, np.ones(6) / 6, 'same'); return w * adsr(n, .04, .1, .8, .08) * .2
    if inst == 'xylo':
        w = np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t * 30); return w * np.exp(-t * 14) * adsr(n, .001, 0, 1, .01) * .16
    if inst == 'steel':
        w = np.sin(2 * np.pi * f * t + 1.6 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 8)); return w * np.exp(-t * 6) * adsr(n, .002, 0, 1, .02) * .1
    if inst == 'strings':
        w = sum(2 * ((f * (1 + dt) * t) % 1) - 1 for dt in (-.004, 0, .005)) / 3
        w = np.convolve(w, np.ones(10) / 10, 'same'); return w * adsr(n, .25, .1, .9, .3) * .12
    if inst == 'slap':
        w = np.sign(np.sin(2 * np.pi * f * t)) * np.exp(-t * 9) + np.sin(2 * np.pi * f * t); return w * adsr(n, .002, .05, .6, .02) * .2
    if inst == 'piano':
        w = sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * (1.2 + k * .9)) for k, a in ((1, 1), (2, .45), (3, .22), (4, .1)))
        return w * adsr(n, .004, 0, 1, .25) * .2
def drum(p, g):
    if p == 36: k = int(.2 * SR); t = np.arange(k) / SR; return np.sin(2 * np.pi * (110 * t - 260 * t * t)) * np.exp(-t * 20) * .9 * g
    if p == 38: k = int(.18 * SR); t = np.arange(k) / SR; return (rng.uniform(-1, 1, k) * .8 + .35 * np.sin(2 * np.pi * 200 * t)) * np.exp(-t * 24) * .5 * g
    if p == 49: k = int(1.1 * SR); t = np.arange(k) / SR; return np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-t * 3.5) * .22 * g
    if p == 46: k = int(.25 * SR); t = np.arange(k) / SR; return np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-t * 14) * .15 * g
    k = int(.045 * SR); return np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-np.arange(k) / SR * 80) * .16 * g
INST = {'Lead (square)': 'square', 'Brass': 'brass', 'Xylophone': 'xylo', 'Steel drums': 'steel', 'Strings': 'strings', 'Slap bass': 'slap',
        'Piano (right hand)': 'piano', 'Piano (left hand)': 'piano', 'Strings (soft)': 'strings'}
def render(tracks, length, bpm, loops=1):
    s16 = 60 / bpm / 4; out = np.zeros(int(length * s16 * SR * loops) + 2 * SR)
    for L in range(loops):
        for tn, (ch, prog, notes) in tracks.items():
            for s, d, p, v in notes:
                st = int((s + L * length) * s16 * SR); g = v / 127
                w = drum(p, g) if ch == 9 else voice(INST[tn], p, int(d * s16 * SR) + int(.25 * SR if INST[tn] == 'piano' else 0)) * g
                e = min(len(out), st + len(w)); out[st:e] += w[:e - st]
    return out / (np.abs(out).max() / .85)
def save_wav(path, x):
    with wave.open(path, 'wb') as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((x * 32767).astype('<i2').tobytes())

os.chdir('/tmp/music')
for name, fn in (('hatty-round-theme', theme), ('hatty-menu', menu)):
    tr, L, bpm = fn(); save_mid(name + '.mid', tr, L, bpm); save_wav(name + '.wav', render(tr, L, bpm, 1))
    print(name, round(L / 4 * 60 / bpm, 1), 's')
