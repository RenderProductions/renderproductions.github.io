# Hatty-Hunt music: written as note lists, saved as General MIDI files (to edit in any DAW / MuseScore)
# and rendered with a small chiptune synth for a quick listen.
import mido, numpy as np, wave
BPM = 150; TPB = 480; E = TPB // 2          # ticks per eighth
SR = 44100
R = None
# ---------------------------------------------------------------- the theme (16 bars, loops)
LEAD = [
 # A: C | Am | F | G | C | Am | F G | C
 [(67,1),(72,1),(76,1),(79,1),(76,2),(72,2)],
 [(69,1),(72,1),(76,1),(81,1),(79,2),(76,2)],
 [(77,1),(76,1),(74,1),(72,1),(69,2),(72,2)],
 [(74,2),(71,1),(67,1),(71,2),(74,2)],
 [(67,1),(72,1),(76,1),(79,1),(84,2),(79,2)],
 [(81,1),(79,1),(76,1),(72,1),(76,2),(81,2)],
 [(77,1),(81,1),(79,1),(77,1),(74,1),(77,1),(76,1),(74,1)],
 [(72,3),(R,1),(67,1),(R,1),(72,2)],
 # B: F | G | Em | Am | F | G | Dm | G
 [(77,2),(R,1),(77,1),(81,2),(77,2)],
 [(79,2),(R,1),(79,1),(83,2),(79,2)],
 [(76,1),(79,1),(83,1),(79,1),(76,1),(71,1),(76,2)],
 [(72,1),(76,1),(81,1),(76,1),(72,2),(69,2)],
 [(65,1),(69,1),(72,1),(77,1),(81,2),(77,2)],
 [(79,1),(83,1),(86,1),(83,1),(79,2),(74,2)],
 [(77,1),(74,1),(69,1),(74,1),(77,2),(81,2)],
 [(79,1),(77,1),(76,1),(74,1),(71,2),(67,2)],
]
CH = {'C':(48,(60,64,67)),'Am':(45,(57,60,64)),'F':(41,(57,60,65)),'G':(43,(55,59,62)),'Em':(40,(55,59,64)),'Dm':(38,(57,62,65))}
CHORDS = [['C'],['Am'],['F'],['G'],['C'],['Am'],['F','G'],['C'], ['F'],['G'],['Em'],['Am'],['F'],['G'],['Dm'],['G']]

def theme():
    lead, stab, bass, drums = [], [], [], []   # (start_eighth, len_eighths, pitch, vel)
    for b, bar in enumerate(LEAD):
        t = b * 8
        for p, d in bar:
            if p is not None: lead.append((t, d * 0.8, p, 100))
            t += d
        chs = CHORDS[b]; per = 8 // len(chs)
        for i, c in enumerate(chs):
            root, tri = CH[c]; t0 = b * 8 + i * per
            # oom-pah bass: root, fifth, octave, fifth (quarters, short)
            for q in range(per // 2):
                p = [root, root + 7, root + 12, root + 7][q % 4]
                bass.append((t0 + q * 2, 1.4, p, 110))
            # chord stabs on the off-beats
            for q in range(per // 2):
                for n in tri: stab.append((t0 + q * 2 + 1, 0.6, n, 60))
        # drums: kick 1 & 3, snare 2 & 4, hats on eighths, a fill closing each half
        for e in range(8):
            drums.append((b * 8 + e, 0.25, 42, 55 if e % 2 else 75))
        for e in (0, 4): drums.append((b * 8 + e, 0.5, 36, 120))
        if b % 8 == 7: 
            drums += [(b * 8 + 2, .5, 38, 100), (b * 8 + 5, .5, 38, 90), (b * 8 + 6, .5, 38, 105), (b * 8 + 7, .5, 38, 120)]
        else:
            for e in (2, 6): drums.append((b * 8 + e, 0.5, 38, 105))
        if b in (0, 8): drums.append((b * 8, 2, 49, 100))
    return {'Lead (square)': (0, 80, lead), 'Chords (square)': (1, 81, stab), 'Bass': (2, 38, bass), 'Drums': (9, 0, drums)}, 16 * 8

def clear():
    lead = [(0,.45,67,110),(.5,.45,72,110),(1,.45,76,110),(1.5,.45,79,110),(2,1.6,84,120),(4,.45,79,100),(4.5,.45,84,110),(5,2.8,88,120)]
    stab = [(t,1.6 if t==2 else 2.8,n,70) for t in (2,5) for n in (60,64,67)]
    bass = [(0,1.6,48,110),(2,1.6,43,110),(4,.8,48,110),(5,2.8,36,120)]
    drums = [(2,.5,36,120),(2,2,49,100),(5,.5,36,120),(5,3,49,110),(4,.25,38,100),(4.5,.25,38,110)]
    return {'Lead (square)': (0, 80, lead), 'Chords (square)': (1, 81, stab), 'Bass': (2, 38, bass), 'Drums': (9, 0, drums)}, 8

def over():
    # the sad trombone, Hattian style: down by half steps, last one long and wobbly
    lead = [(0,1.6,67,110),(2,1.6,66,105),(4,1.6,65,100),(6,5,64,110)]
    bass = [(0,1.6,43,100),(2,1.6,42,100),(4,1.6,41,100),(6,5,40,110)]
    drums = [(6,.5,36,110),(6,.5,38,90)]
    return {'Lead (square)': (0, 80, lead), 'Bass': (2, 38, bass), 'Drums': (9, 0, drums)}, 12

def save_mid(name, tracks, length):
    mid = mido.MidiFile(ticks_per_beat=TPB)
    meta = mido.MidiTrack(); mid.tracks.append(meta)
    meta.append(mido.MetaMessage('track_name', name=name, time=0))
    meta.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(BPM), time=0))
    meta.append(mido.MetaMessage('time_signature', numerator=4, denominator=4, time=0))
    for tn, (ch, prog, notes) in tracks.items():
        tr = mido.MidiTrack(); mid.tracks.append(tr)
        tr.append(mido.MetaMessage('track_name', name=tn, time=0))
        if ch != 9: tr.append(mido.Message('program_change', channel=ch, program=prog, time=0))
        ev = []
        for s, d, p, v in notes:
            ev.append((round(s * E), 1, p, v)); ev.append((round((s + d) * E), 0, p, 0))
        ev.sort(key=lambda e: (e[0], e[1]))
        now = 0
        for t, on, p, v in ev:
            tr.append(mido.Message('note_on' if on else 'note_off', channel=ch, note=p, velocity=v if on else 0, time=t - now)); now = t
        tr.append(mido.MetaMessage('end_of_track', time=max(0, length * E - now)))
    mid.save(name)

# ---------------------------------------------------------------- a tiny chiptune synth for the preview
def hz(p): return 440 * 2 ** ((p - 69) / 12)
def env(n, a=.004, rel=.04):
    e = np.ones(n); ka = max(1, int(a * SR)); kr = max(1, int(rel * SR))
    e[:ka] = np.linspace(0, 1, ka); e[-kr:] *= np.linspace(1, 0, kr); return e
def square(f, n, duty=.5, wob=0):
    t = np.arange(n) / SR
    ph = (f * t + (wob * np.sin(2 * np.pi * 5.5 * t) * t if wob else 0)) % 1
    return np.where(ph < duty, 1.0, -1.0)
def tri(f, n):
    ph = (f * np.arange(n) / SR) % 1; return 4 * np.abs(ph - .5) - 1
rng = np.random.default_rng(1)
def render(tracks, length, loops=1, last_wobble=False):
    spe = 60 / BPM / 2; total = int(length * spe * SR * loops) + SR
    out = np.zeros(total)
    for loop in range(loops):
        off = loop * length
        for tn, (ch, prog, notes) in tracks.items():
            for i, (s, d, p, v) in enumerate(notes):
                n = int(d * spe * SR); st = int((s + off) * spe * SR); g = v / 127
                if ch == 9:
                    if p == 36:   # kick: falling sine
                        k = int(.18 * SR); t = np.arange(k) / SR
                        w = np.sin(2 * np.pi * (120 * t - 300 * t * t)) * np.exp(-t * 22); amp = .9
                    elif p == 38: # snare
                        k = int(.16 * SR); t = np.arange(k) / SR
                        w = (rng.uniform(-1, 1, k) * .8 + .3 * np.sin(2 * np.pi * 190 * t)) * np.exp(-t * 26); amp = .5
                    elif p == 49: # crash
                        k = int(.9 * SR); t = np.arange(k) / SR
                        w = rng.uniform(-1, 1, k) * np.exp(-t * 4); w = np.diff(w, prepend=0); amp = .22
                    else:         # hat
                        k = int(.04 * SR); w = np.diff(rng.uniform(-1, 1, k), prepend=0) * np.exp(-np.arange(k) / SR * 90); amp = .18
                    out[st:st + k] += w[:len(out) - st] * amp * g
                    continue
                wob = 6 if (last_wobble and i == len(notes) - 1) else 0
                if ch == 0: w = square(hz(p), n, .5, wob) * .16
                elif ch == 1: w = square(hz(p), n, .25) * .06
                else: w = tri(hz(p), n) * .35
                dec = np.exp(-np.arange(n) / SR * (3 if ch == 0 else 6)) * .6 + .4 if ch != 2 else 1
                out[st:st + n] += (w * env(n) * dec * g)[:len(out) - st]
    out /= max(1e-9, np.abs(out).max()) / .85
    return out
def save_wav(path, x):
    with wave.open(path, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((x * 32767).astype('<i2').tobytes())

import os; os.chdir('/tmp/music')
for name, fn, loops, wob in [('hatty-theme', theme, 2, False), ('hatty-round-clear', clear, 1, False), ('hatty-game-over', over, 1, True)]:
    tr, L = fn(); save_mid(name + '.mid', tr, L); save_wav(name + '.wav', render(tr, L, loops, wob))
print('ok')
