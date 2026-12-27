"""Composes and renders the three soundtracks: python3 scripts/music.py  (needs numpy, scipy, ffmpeg)

Every note is written into a circular buffer and the reverb is circular too, so each track loops with no seam.
The files carry a short overlap at both ends; the player loops inside it (see src/audio/sound.ts, PAD).
"""
import subprocess, sys, os
import numpy as np
from scipy.signal import butter, sosfilt, lfilter
SR, PAD = 44100, 0.25
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def filt(x, kind, f, order=2): return sosfilt(butter(order, np.array(f) / (SR / 2), kind, output='sos'), x, axis=-1)
def env(n, a, d, power=1.0):
    t = np.arange(n) / SR; return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d) ** power
def fade(x, s=0.02):
    k = min(len(x), int(s * SR)); x[-k:] *= np.linspace(1, 0, k); return x

class Track:
    def __init__(s, bpm, bars):
        s.beat = 60 / bpm; s.n = int(round(bars * 4 * s.beat * SR)); s.bus = {}
    def add(s, bus, beat, x, gain=1.0, pan=0.0):
        b = s.bus.setdefault(bus, np.zeros((2, s.n)))
        i = (int(beat * s.beat * SR) + np.arange(len(x))) % s.n
        a = (pan + 1) * np.pi / 4
        np.add.at(b[0], i, x * gain * np.cos(a) * 1.414); np.add.at(b[1], i, x * gain * np.sin(a) * 1.414)
    def twice(s, x): return np.concatenate([x, x], axis=1)
    def loopfilt(s, x, *a): return filt(s.twice(x), *a)[:, s.n:]          # second lap: filter state has settled
    def room(s, x, seconds, bright):
        m = min(s.n, int(seconds * 1.6 * SR)); t = np.arange(m) / SR; ir = np.zeros((2, s.n))
        for c in range(2):
            w = rng.standard_normal(m); lo, hi = filt(w, 'lowpass', bright), w - filt(w, 'lowpass', bright)
            ir[c, :m] = (lo * np.exp(-6.9 * t / seconds) + 0.35 * hi * np.exp(-6.9 * t / (seconds * 0.35))) * np.minimum(1, t / 0.012)
        ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
        return np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir), s.n)
    def echo(s, x, beats, fb=0.45, taps=5):
        out, d = np.zeros_like(x), int(beats * s.beat * SR)
        for k in range(1, taps + 1): out += np.roll(x if k % 2 else x[::-1], d * k, axis=1) * fb ** k
        return s.loopfilt(out, 'lowpass', 3200)
    def pump(s, depth, beats=1.0):
        t = (np.arange(s.n) / SR / s.beat) % beats; return 1 - depth * np.exp(-t * 5)
    def save(s, name, x, lufs):
        x = s.loopfilt(x, 'highpass', 32); x = x / np.abs(x).max()
        x = np.tanh(x * 1.7) / np.tanh(1.7)                                 # soft glue, no hard peaks
        p = int(PAD * SR); y = np.concatenate([x[:, -p:], x, x[:, :p]], axis=1) * 0.7
        os.makedirs('public/music', exist_ok=True); out = f'public/music/{name}.mp3'
        raw = y.T.astype('<f4').tobytes(); inp = ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-']
        r = subprocess.run(['ffmpeg', '-hide_banner', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'ebur128', '-f', 'null', '-'], input=raw, capture_output=True).stderr.decode()
        now = float(r[r.rindex('I:') + 2:].split()[0])
        subprocess.run(inp + ['-af', f'volume={lufs - now}dB,alimiter=limit=0.89:level=false', '-b:a', '128k', out], input=raw, check=True)
        print(name, f'loop {s.n / SR:.6f} s, {os.path.getsize(out) // 1024} KB, was {now} LUFS')

# ---- Instruments
def saw(f, n, ph=0.0):
    t = np.arange(n) / SR; x = np.zeros(n); k = 1
    while k * f < 9000 and k <= 40: x += np.sin(2 * np.pi * k * f * t + ph * k) / k; k += 1
    return x * 0.6
def pad(f, dur, cut):
    n = int((dur + 1.6) * SR); x = sum(saw(f * 2 ** (c / 1200), n, rng.uniform(0, 6)) for c in (-9, 0, 8)) / 3
    t = np.arange(n) / SR; e = np.minimum(1, t / 0.7) * np.minimum(1, np.maximum(0, (dur + 1.6 - t) / 1.6))
    return filt(x, 'lowpass', cut) * e
def bell(f, d=1.6):
    n = int(d * 2.2 * SR); t = np.arange(n) / SR
    return fade((np.sin(2 * np.pi * f * t + 1.6 * np.exp(-t / 0.18) * np.sin(2 * np.pi * 3 * f * t)) + 0.25 * np.sin(4 * np.pi * f * t) * np.exp(-t * 3)) * env(n, 0.004, d * 0.45))
def pluck(f, d=0.3, cut=2600):
    n = int(d * 5 * SR); x = saw(f, n) ; dark = filt(x, 'lowpass', 700); t = np.arange(n) / SR
    return fade((filt(x, 'lowpass', cut) * np.exp(-t / (d * 0.35)) + dark * 0.8) * env(n, 0.003, d))
def lead(f, dur, slide=None, vib=5.2):
    n = int((dur + 0.35) * SR); t = np.arange(n) / SR
    fr = f * (1 + 0.006 * np.sin(2 * np.pi * vib * t) * np.clip((t - 0.25) * 3, 0, 1))
    if slide: fr = fr * (1 + (slide / f - 1) * np.exp(-t / 0.045))
    p = 2 * np.pi * np.cumsum(fr) / SR; x = np.sin(p) + 0.42 * np.sin(2 * p) + 0.22 * np.sin(3 * p) + 0.1 * np.sin(4 * p)
    return x * np.minimum(1, t / 0.03) * np.minimum(1, np.maximum(0, (dur + 0.35 - t) / 0.35))
def flute(f, dur, slide=None):                                               # bansuri: soft tone with breath in it
    n = int((dur + 0.3) * SR); t = np.arange(n) / SR
    fr = f * (1 + 0.007 * np.sin(2 * np.pi * 4.8 * t) * np.clip((t - 0.35) * 2, 0, 1))
    if slide: fr = fr * (1 + (slide / f - 1) * np.exp(-t / 0.07))
    p = 2 * np.pi * np.cumsum(fr) / SR; b = filt(rng.standard_normal(n), 'bandpass', [f * 0.9, min(f * 2.6, 9000)])
    x = np.sin(p) + 0.32 * np.sin(2 * p) + 0.14 * np.sin(3 * p) + 0.05 * np.sin(4 * p) + b * (0.10 + 0.35 * np.exp(-t / 0.05))
    return x * np.minimum(1, t / 0.07) * np.minimum(1, np.maximum(0, (dur + 0.3 - t) / 0.3))
def string(f, d=1.6, bright=0.5, buzz=0.0):                                  # plucked string (Karplus-Strong); buzz makes it a sitar
    n = int(d * 1.6 * SR); N = SR / f; k = int(N - 0.5); frac = N - 0.5 - k
    ex = np.zeros(n); ex[:k] = rng.uniform(-1, 1, k); ex = lfilter([bright], [1, bright - 1], ex); g = 10 ** (-3 / (d * f))
    a = np.zeros(k + 3); a[0] = 1; a[k] -= g * 0.5 * (1 - frac); a[k + 1] -= g * 0.5; a[k + 2] -= g * 0.5 * frac
    x = lfilter([1], a, ex); x /= np.abs(x).max() + 1e-9
    if buzz: t = np.arange(n) / SR; x = x + buzz * filt(np.tanh(6 * x) * np.exp(-t / (d * 0.5)), 'highpass', 1100)
    return fade(x, 0.05)
def kick(v=1.0):
    n = int(0.42 * SR); t = np.arange(n) / SR; p = 2 * np.pi * np.cumsum(48 + 130 * np.exp(-t / 0.028)) / SR
    return fade(np.tanh(1.6 * np.sin(p) * np.exp(-t / 0.15)) * v + 0.25 * rng.standard_normal(n) * np.exp(-t / 0.003))
def clap():
    n = int(0.35 * SR); t = np.arange(n) / SR; e = sum(np.where(t >= o, np.exp(-np.maximum(0, t - o) / w), 0) for o, w in ((0, .006), (.011, .006), (.023, .09)))
    return fade(filt(rng.standard_normal(n), 'bandpass', [900, 5200]) * e)
def hat(d=0.03):
    n = int(max(0.1, d * 5) * SR); return fade(filt(rng.standard_normal(n), 'highpass', 6800) * env(n, 0.001, d))
def drum(f, d=0.22, bend=0.35, slap=0.3):                                    # tabla and dhol strokes
    n = int(d * 4 * SR); t = np.arange(n) / SR; p = 2 * np.pi * np.cumsum(f * (1 + bend * np.exp(-t / 0.05))) / SR
    x = np.sin(p) * np.exp(-t / d) + 0.45 * np.sin(2 * p) * np.exp(-t / (d * .6)) + 0.25 * np.sin(3.01 * p) * np.exp(-t / (d * .4))
    return fade(x + slap * filt(rng.standard_normal(n), 'bandpass', [1200, 5000]) * np.exp(-t / 0.008))

# ---- Galaxy: dreamy synthwave, 88 bpm, F#m D A E
def galaxy():
    T = Track(88, 16); chords = [[54, 61, 64, 69], [50, 57, 61, 66], [57, 61, 64, 71], [52, 59, 64, 68]]
    tune = [(0, 73, 1.5), (1.5, 76, .5), (2, 78, 2), (4, 76, 1), (5, 73, 1), (6, 69, 2), (8, 71, 1.5), (9.5, 73, .5), (10, 76, 2), (12, 71, 3), (15, 73, 1)]
    tune2 = [(0, 81, 1.5), (1.5, 80, .5), (2, 78, 1), (3, 76, 1), (4, 78, 3), (7, 76, 1), (8, 73, 1), (9, 76, 1), (10, 81, 2), (12, 80, 2), (14, 76, 2)]
    for bar in range(16):
        c, b, late = chords[bar % 4], bar * 4, bar >= 8
        for i, m in enumerate(c): T.add('pad', b, pad(hz(m), 4 * T.beat, 1500 if late else 1100), 0.30, (-.7, .7, -.35, .35)[i])
        for e in range(8): T.add('bass', b + e / 2, pluck(hz(c[0] - 12 + (12 if e in (3, 6) else 0)), 0.2, 1500), 0.62 if e % 2 else 0.8)
        run = [c[0] + 12, c[1] + 12, c[2] + 12, c[3] + 12, c[2] + 12, c[3] + 12, c[1] + 24, c[3] + 12]
        for q in range(16): T.add('arp', b + q / 4, pluck(hz(run[q % 8]), 0.13, 3600), 0.20 + 0.07 * (q % 4 == 0), 0.55 * np.sin(q * 0.8))
        for k in (0, 2, 2.75) if bar % 2 else (0, 2): T.add('drum', b + k, kick(), 0.85)
        for k in (1, 3): T.add('snare', b + k, clap(), 0.42)
        for e in range(8): T.add('hat', b + e / 2, hat(.06 if e % 4 == 3 else .025), 0.16 if e % 2 else 0.09, 0.3)
    for part, start in ((tune, 0), (tune, 16), (tune2, 32), (tune, 48)):
        prev = None
        for at, m, d in part:
            T.add('lead', start + at, lead(hz(m), d * T.beat * .92, hz(prev) if prev else None), 0.30); prev = m
            if start >= 32: T.add('bell', start + at, bell(hz(m + 12)), 0.10, -.3)
    B = T.bus; duck = T.pump(.35)
    wet = B['pad'] * .5 + B['arp'] * .45 + B['lead'] * .5 + B['snare'] * .5 + B['bell']
    x = (B['pad'] + B['bass'] + B['arp']) * duck + B['drum'] + B['snare'] + B['hat'] + B['lead'] + B['bell'] + T.echo(B['lead'] + B['arp'] * .8, .75) * .6 + T.room(wet, 2.8, 4000) * .55 * duck
    T.save('galaxy', x, -15)

# ---- Fire: sitar, drone and dhol, 104 bpm, D minor with a raised seventh
def fire():
    T = Track(104, 16); roots = [38, 38, 34, 36, 38, 38, 43, 45]
    riff = [(0, 74, .5), (.5, 74, .25), (.75, 77, .25), (1, 76, .5), (1.5, 74, .5), (2, 73, .5), (2.5, 74, 1), (3.5, 69, .5), (4, 70, .5), (4.5, 69, .5), (5, 67, .5), (5.5, 69, 1.5), (7, 73, .5), (7.5, 74, .5)]
    riff2 = [(0, 81, .75), (.75, 82, .25), (1, 81, .5), (1.5, 79, .5), (2, 77, .5), (2.5, 76, .5), (3, 77, 1), (4, 74, .5), (4.5, 76, .5), (5, 77, .5), (5.5, 76, .5), (6, 73, 1), (7, 69, .5), (7.5, 73, .5)]
    for bar in range(16):
        b, r = bar * 4, roots[bar % 8]
        for i, m in enumerate((r + 12, r + 19, r + 24)): T.add('pad', b, pad(hz(m), 4 * T.beat, 900), 0.24, (-.6, .6, 0)[i])
        for q, m in enumerate((45, 50, 50, 38)): T.add('drone', b + q, string(hz(m + 12), 2.6, .6, .5), 0.17, (-.4, .2, .4, 0)[q])   # tanpura
        for e in (0, .75, 1.5, 2, 2.75, 3.5): T.add('bass', b + e, pluck(hz(r + (12 if e in (.75, 2.75) else 0)), .18, 1300), .5)
        for k in (0, 1.5, 2) if bar % 2 == 0 else (0, 1.5, 2, 3.25): T.add('drum', b + k, kick(), .6)
        for k in (0, .75, 1.5, 2.5, 3): T.add('perc', b + k, drum(105, .2, .5, .25), .42, -.25)                 # low side
        for k in (.5, 1, 1.25, 1.75, 2.25, 2.75, 3.25, 3.5, 3.75): T.add('perc', b + k, drum(330 if k % 1 else 392, .07, .04, .55), .24 + .08 * (k % 1 == .5), .35)
        for k in (1, 3): T.add('snare', b + k, clap(), .34)
        for q in range(16): T.add('hat', b + q / 4, hat(.018), .10 if q % 4 == 2 else .055, -.3)
        for at, m, d in (riff2 if bar // 4 == 2 else riff) if bar % 2 == 0 else []:
            T.add('sitar', b + at, string(hz(m), max(.9, d * 1.8), .7, .55), .68, .08)
            if bar >= 8: T.add('lead', b + at, lead(hz(m - 12), d * T.beat * .85), .13, -.2)
    B = T.bus; duck = T.pump(.25)
    x = (B['pad'] + B['bass'] + B['drone']) * duck + B['drum'] + B['perc'] + B['snare'] + B['hat'] + B['sitar'] + B['lead'] + T.echo(B['sitar'], .75, .38, 4) * .45 + T.room(B['sitar'] * .6 + B['pad'] * .4 + B['snare'] * .4 + B['perc'] * .3 + B['drone'] * .5, 1.9, 3500) * .5
    crack = np.zeros((2, T.n))
    for _ in range(260): i = rng.integers(0, T.n - 900); crack[:, i:i + 600] += filt(rng.standard_normal(600), 'bandpass', [1800, 7000]) * np.exp(-np.arange(600) / 90) * rng.uniform(.03, .14) * np.array([[rng.uniform(.2, 1)], [rng.uniform(.2, 1)]])
    T.save('fire', x + crack, -15)

# ---- Ocean: bansuri and harp over slow waves, 72 bpm, F Am Dm Bb
def ocean():
    T = Track(72, 16); chords = [[53, 60, 64, 69], [57, 60, 64, 67], [50, 57, 60, 65], [46, 53, 57, 62]]
    a = [(0, 72, 2), (2, 74, .5), (2.5, 72, .5), (3, 69, 1), (4, 67, 1.5), (5.5, 69, .5), (6, 72, 2), (8, 74, 1.5), (9.5, 77, .5), (10, 76, 1), (11, 74, 1), (12, 72, 3), (15, 69, 1)]
    a2 = [(0, 81, 2), (2, 79, 1), (3, 77, 1), (4, 76, 2), (6, 79, 1), (7, 76, 1), (8, 77, 1.5), (9.5, 76, .5), (10, 74, 2), (12, 74, 1), (13, 72, 1), (14, 70, 1), (15, 69, 1)]
    for bar in range(16):
        c, b = chords[bar % 4], bar * 4
        for i, m in enumerate(c): T.add('pad', b, pad(hz(m), 4 * T.beat, 1000), .30, (-.7, .6, -.3, .4)[i])
        T.add('bass', b, pluck(hz(c[0] - 12), 1.0, 900), .7); T.add('bass', b + 2.5, pluck(hz(c[0] - 12), .6, 900), .5)
        for q, k in enumerate((0, 1, 2, 3, 4, 3, 2, 1)): T.add('harp', b + q / 2, string(hz((c + [c[1] + 12])[k] + 12), 2.0, .45), .34 if q else .42, .5 * np.sin(q))
        for k in (0, 2.5): T.add('drum', b + k, drum(72, .28, .5, .06), .5)
        for q in range(8): T.add('shaker', b + q / 2, hat(.035), .07 if q % 2 else .035, .35)
    for part, start in ((a, 0), (a2, 16), (a, 32), (a2, 48)):
        prev = None
        for at, m, d in part:
            T.add('flute', start + at, flute(hz(m), d * T.beat * .95, hz(prev) if prev else None), .34, -.05); prev = m
            if start >= 32: T.add('bell', start + at, bell(hz(m + 12), 2), .05, .5)
    B = T.bus; t = np.arange(T.n) / T.n; w = rng.standard_normal((2, T.n)); surf = T.loopfilt(w, 'bandpass', [220, 1500])
    swell = np.stack([.5 + .5 * np.sin(2 * np.pi * (5 * t + p)) for p in (0, .3)]) ** 2
    x = B['pad'] + B['bass'] + B['harp'] + B['drum'] + B['shaker'] + B['flute'] + B['bell'] + surf * swell * .13 + T.echo(B['flute'] + B['harp'] * .5, 1.0, .4) * .4 + T.room(B['flute'] * .8 + B['harp'] * .7 + B['pad'] * .5 + B['bell'], 3.4, 3800) * .6
    T.save('ocean', x, -15)

for name in sys.argv[1:] or ['galaxy', 'fire', 'ocean']: globals()[name]()
