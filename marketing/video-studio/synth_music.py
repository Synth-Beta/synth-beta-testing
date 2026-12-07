"""Original 124 BPM house bed (kick, offbeat hat, clap, sub + chord pad) -> public/synth/bed.wav,
then mix under the voice with sidechain ducking -> public/synth/mix.m4a."""
import json
import subprocess
import wave
from pathlib import Path

import numpy as np

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
D = Path(__file__).parent / "public" / "synth"
SR, BPM = 48000, 124
dur = json.loads((D / "base.words.json").read_text(encoding="utf-8"))["duration"] + 1.5
n = int(SR * dur)
beat = 60 / BPM
out = np.zeros(n)
rng = np.random.default_rng(7)


def add(sig, t):
    i = int(t * SR)
    if i < n:
        out[i:i + len(sig)] += sig[: n - i]


tk = np.arange(int(0.35 * SR)) / SR
kick = np.sin(2 * np.pi * (45 * tk + 75 / 18 * (1 - np.exp(-18 * tk)))) * np.exp(-7 * tk)
th = np.arange(int(0.06 * SR)) / SR
hat = np.diff(rng.standard_normal(len(th) + 1)) * np.exp(-60 * th) * 0.25
tc = np.arange(int(0.18 * SR)) / SR
clap = rng.standard_normal(len(tc)) * np.exp(-22 * tc) * 0.22

# Am - F - C - G, one chord per bar.
chords = [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 261.63, 329.63], [196.0, 246.94, 293.66]]
bar = 4 * beat
tb = np.arange(int(bar * SR)) / SR
env = np.minimum(1, tb / 0.4) * np.minimum(1, (bar - tb) / 0.4)

b, k = 0.0, 0
while b < dur:
    if k % 4 == 0:
        ch = chords[(k // 4) % 4]
        pad = sum(np.sin(2 * np.pi * f * tb) + 0.3 * np.sin(4 * np.pi * f * tb) for f in ch) * env * 0.05
        sub = np.sin(2 * np.pi * ch[0] / 4 * tb) * env * 0.18
        add(pad + sub, b)
    if b > 2 * bar:  # 2-bar intro: pad only, then the beat drops
        add(kick * 0.9, b)
        add(hat, b + beat / 2)
        if k % 2 == 1:
            add(clap, b)
    b += beat
    k += 1

fade = int(1.5 * SR)
out[-fade:] *= np.linspace(1, 0, fade)
out = out / np.max(np.abs(out)) * 0.9
with wave.open(str(D / "bed.wav"), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((out * 32767).astype(np.int16).tobytes())

# Music audible under the voice (-13 dB), ducked ~6 dB more while he talks.
subprocess.run(
    [FF, "-v", "error", "-y", "-i", str(D / "base.mp4"), "-i", str(D / "bed.wav"), "-filter_complex",
     "[0:a]aformat=channel_layouts=stereo,asplit=2[voice][sc];[1:a]volume=-13dB,aformat=channel_layouts=stereo[mus];"
     "[mus][sc]sidechaincompress=threshold=0.03:ratio=4:attack=15:release=350[duck];"
     "[voice][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[a]",
     "-map", "[a]", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", str(D / "mix.m4a")],
    check=True,
)
print("bed.wav + mix.m4a written,", round(dur, 1), "s")
# Voice-only track (version A: add a trending sound in-app).
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "base.mp4"), "-vn", "-ac", "2", "-af", "loudnorm=I=-14:TP=-1.5:LRA=9", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", str(D / "voice.m4a")], check=True)
