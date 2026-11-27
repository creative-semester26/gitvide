"""산뜻한 배경음악 합성 (순수 파이썬): C장조 I–V–vi–IV, 112bpm, 마림바풍 아르페지오 + 베이스 + 패드 + 가벼운 리듬"""
import math
import random
import struct
import sys
import wave
from array import array

SR = 32000
DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 142.0
BPM = 112
BEAT = 60 / BPM
BAR = BEAT * 4
N = int(SR * (DUR + 1))
L = array("f", bytes(4 * N))
R = array("f", bytes(4 * N))
random.seed(7)

TAU = 2 * math.pi
TABLE_N = 4096
SINE = [math.sin(TAU * i / TABLE_N) for i in range(TABLE_N)]


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def add(t0, length, gen, pan=0.0, gain=1.0):
    s0 = int(t0 * SR)
    n = min(int(length * SR), N - s0)
    gl = gain * math.cos((pan + 1) * math.pi / 4) * 1.414
    gr = gain * math.sin((pan + 1) * math.pi / 4) * 1.414
    for i in range(n):
        v = gen(i)
        L[s0 + i] += v * gl
        R[s0 + i] += v * gr


def tone(freq, decay, harmonics=((1, 1.0),), attack=0.004):
    incs = [(freq * h * TABLE_N / SR, a) for h, a in harmonics]
    att = int(attack * SR)
    k = math.exp(-1 / (decay * SR))

    def gen(i, st={"env": 1.0}):
        if i == 0:
            st["env"] = 1.0
        st["env"] *= k
        env = st["env"] * (i / att if i < att else 1.0)
        v = 0.0
        for inc, a in incs:
            v += a * SINE[int(i * inc) % TABLE_N]
        return v * env

    return gen


def pad(freqs, length, gain):
    incs = []
    for f in freqs:
        for det in (-0.12, 0.12):
            incs.append(f * 2 ** (det / 12) * TABLE_N / SR)
    n = int(length * SR)
    a, r = int(0.6 * SR), int(0.8 * SR)

    def gen(i):
        env = min(1.0, i / a, (n - i) / r)
        v = 0.0
        for inc in incs:
            v += SINE[int(i * inc) % TABLE_N]
        return v * env / len(incs)

    return gen


def kick(i):
    t = i / SR
    f = 50 + 80 * math.exp(-t * 30)
    return math.sin(TAU * (50 * t + 80 * (1 - math.exp(-t * 30)) / 30)) * math.exp(-t * 9)


def hat_gen():
    prev = [0.0]

    def gen(i):
        x = random.uniform(-1, 1)
        hp = x - prev[0]  # 간단한 고역 통과
        prev[0] = x
        return hp * math.exp(-i / SR * 45)

    return gen


def shaker_gen():
    def gen(i):
        t = i / SR
        env = min(1.0, t / 0.02) * math.exp(-t * 18)
        return random.uniform(-1, 1) * env

    return gen


# 코드: (베이스 루트, 코드 구성음)  C  G  Am  F
CHORDS = [(36, [60, 64, 67]), (43, [59, 62, 67]), (45, [60, 64, 69]), (41, [60, 65, 69])]
ARP = [0, 1, 2, 1, 3, 2, 1, 2]  # 8분음표 패턴 (3 = 한 옥타브 위 근음)
MELODY = {  # 4마디 단위 위 선율 (박 위치, 음, 길이 박)
    0: [(0, 76, 1.5), (1.5, 74, 0.5), (2, 72, 1), (3, 74, 1)],
    1: [(0, 74, 1.5), (1.5, 71, 0.5), (2, 67, 2)],
    2: [(0, 72, 1), (1, 76, 1), (2, 79, 1.5), (3.5, 77, 0.5)],
    3: [(0, 77, 1), (1, 76, 1), (2, 74, 2)],
}

bars = int(DUR / BAR) + 1
marimba = ((1, 1.0), (4, 0.18), (10, 0.04))
bell = ((1, 1.0), (2, 0.25), (3, 0.08))
for b in range(bars):
    t0 = b * BAR
    root, chord = CHORDS[b % 4]
    section = "intro" if b < 2 else ("outro" if t0 > DUR - BAR * 2 else "main")
    # 패드
    add(t0, BAR + 0.4, pad([midi(n - 12) for n in chord], BAR + 0.4, 1), gain=0.10)
    # 아르페지오
    for k, idx in enumerate(ARP):
        n = chord[idx] if idx < 3 else chord[0] + 12
        add(t0 + k * BEAT / 2, 0.9, tone(midi(n), 0.22, marimba), pan=(-0.35 if k % 2 else 0.35), gain=0.16)
    if section == "intro":
        continue
    # 베이스
    for beat in (0, 2, 2.5):
        add(t0 + beat * BEAT, 0.8, tone(midi(root), 0.35, ((1, 1.0), (2, 0.3)), attack=0.01), gain=0.30)
    # 리듬
    for beat in (0, 2):
        add(t0 + beat * BEAT, 0.5, kick, gain=0.32)
    for beat in (1, 3):
        add(t0 + beat * BEAT, 0.25, shaker_gen(), gain=0.06)
    for k in range(8):
        add(t0 + k * BEAT / 2 + BEAT / 4 * 0, 0.12, hat_gen(), pan=0.3, gain=0.05 if k % 2 else 0.025)
    # 선율 (8마디마다 등장, 4마디)
    if (b // 4) % 2 == 1 and section == "main":
        for beat, n, ln in MELODY[b % 4]:
            add(t0 + beat * BEAT, ln * BEAT + 0.6, tone(midi(n), 0.45 + ln * 0.15, bell, attack=0.008), pan=0.1, gain=0.13)

# 마스터: 페이드 인/아웃, 정규화
fade_in, fade_out = int(1.0 * SR), int(3.5 * SR)
end = int(DUR * SR)
peak = 1e-9
for i in range(end):
    g = min(1.0, i / fade_in, (end - i) / fade_out)
    L[i] *= g
    R[i] *= g
    peak = max(peak, abs(L[i]), abs(R[i]))
scale = 0.5 / peak  # 약 -6dBFS
with wave.open(sys.argv[2] if len(sys.argv) > 2 else "bgm.wav", "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    buf = bytearray()
    for i in range(end):
        buf += struct.pack("<hh", int(max(-1, min(1, L[i] * scale)) * 32767), int(max(-1, min(1, R[i] * scale)) * 32767))
    w.writeframes(bytes(buf))
print("ok", DUR, "s peak", peak)
