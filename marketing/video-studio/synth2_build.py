"""IMG_3553 ("Spotify Wrapped for live music") -> base, audio (+SFX), caption data.

Run: python synth2_build.py   then   python synth2_final.py
Cuts come from the audio itself (voice onset/offset + silencedetect), not Whisper guesses.
"""
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth2"
SR = 48000

# ---- 1. words (Whisper medium, cached) ----------------------------------------------------
wpath = D / "raw.medium.json"
if not wpath.exists():
    from faster_whisper import WhisperModel

    m = WhisperModel("medium", device="cpu", compute_type="int8")
    segs, _ = m.transcribe(str(D / "raw.mov"), word_timestamps=True, vad_filter=False,
                           initial_prompt="Spotify Wrapped, Synth app, concerts, live music.")
    ws = [{"start": w.start, "end": w.end, "word": w.word.strip()} for s in segs for w in s.words]
    wpath.write_text(json.dumps(ws, indent=1), encoding="utf-8")
words = json.loads(wpath.read_text(encoding="utf-8"))

# ---- 2. cuts: voice onset 0.88s (10ms RMS), end after "bio", pauses > 0.2s tightened ----------
START, END = 0.86, 26.95
sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mov"), "-af",
                      "silencedetect=n=-42dB:d=0.2", "-f", "null", "-"], capture_output=True, text=True).stderr
starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", sil)]
ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", sil)]
remove = [(0.0, START)] + [(s + 0.08, e - 0.07) for s, e in zip(starts, ends) if s > START and e < END]
keep, t = [], 0.0
for s, e in sorted(remove):
    if s > t:
        keep.append((t, s))
    t = max(t, e)
keep.append((t, END))

parts, labels = [], []
for i, (s, e) in enumerate(keep):
    parts.append(f"[0:v]trim={s:.3f}:{e:.3f},setpts=PTS-STARTPTS[v{i}]")
    parts.append(f"[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,"
                 f"afade=t=in:d=0.015,afade=t=out:st={max(0, e - s - 0.015):.3f}:d=0.015[a{i}]")
    labels.append(f"[v{i}][a{i}]")
parts.append(f"{''.join(labels)}concat=n={len(keep)}:v=1:a=1[v][araw]")
# Same voice chain as the Echostage video (user preferred it to RNNoise).
parts.append("[araw]highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=10:release=150:makeup=2,"
             "loudnorm=I=-14:TP=-1.5:LRA=9,aformat=channel_layouts=stereo[a]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts),
                "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "16", "-preset", "slow",
                "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "base.mov")], check=True)
DUR = round(sum(e - s for s, e in keep), 3)


def remap(t):
    out = 0.0
    for s, e in keep:
        if t < s:
            return round(out, 3)  # inside a removed pause -> snap to the join
        if t <= e:
            return round(out + t - s, 3)
        out += e - s
    return round(out, 3)


# ---- 3. captions (spoken words, fixed spelling), reference-style 2-4 word chunks --------------
FIX = {"Wrapped": "Wrapped", "synth": "Synth", "Synth.": "Synth."}
W = [{"start": remap(w["start"]), "end": remap(w["end"]), "word": FIX.get(w["word"], w["word"])} for w in words]
W = [w for w in W if w["end"] > 0 and w["start"] < DUR]
W[0]["start"] = 0.0
caps, cur = [], []
for w in W:
    cur.append(w)
    txt = " ".join(x["word"] for x in cur)
    if len(cur) == 4 or re.search(r"[.,?!]$", w["word"]) or len(txt) > 22:
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
captions = [{"start": c[0]["start"], "end": c[-1]["end"], "text": " ".join(x["word"] for x in c).rstrip(",.").lower()}
            for c in caps]
for a, b in zip(captions, captions[1:]):
    a["end"] = b["start"]  # no blank flashes between chunks


def at(word, after=0.0):
    for w in W:
        if w["start"] >= after and w["word"].lower().strip(",.?!") == word:
            return w["start"]
    raise SystemExit(f"anchor not found: {word}")


synth_t = at("synth")
data = {
    "duration": DUR,
    "captions": captions,
    "reveal": synth_t,                        # big pink "synth" word (like the reference's "distribution")
    "noAds": at("no"),                        # "no money, no ads" beat
    "cta": at("link"),                        # pink "link in bio" pill
}
(ROOT / "src/synth2").mkdir(exist_ok=True)
(ROOT / "src/synth2/data.json").write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")

# ---- 4. sound effects (synthesised, original) -----------------------------------------------
rng = np.random.default_rng(3)
n = int(DUR * SR) + SR
sfx = np.zeros(n)


def place(sig, t):
    i = max(0, int(t * SR))
    sfx[i:i + len(sig)] += sig[: n - i]


def tt(sec):
    return np.arange(int(sec * SR)) / SR


def bandnoise(sec, lo, hi):
    x = rng.standard_normal(int(sec * SR))
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X[(f < lo) | (f > hi)] = 0
    y = np.fft.irfft(X, len(x))
    return y / (np.abs(y).max() + 1e-9)


def whoosh(sec=0.55):
    t = tt(sec)
    env = np.sin(np.pi * t / sec) ** 2
    return bandnoise(sec, 300, 6000) * env * 0.5


def pop():
    t = tt(0.12)
    return np.sin(2 * np.pi * (900 * t - 2500 * t * t)) * np.exp(-38 * t) * 0.55


def riser(sec=1.3):
    t = tt(sec)
    env = (t / sec) ** 2.2
    tone = np.sin(2 * np.pi * (220 * t + 330 * t * t / sec))
    return (bandnoise(sec, 1500, 9000) * 0.6 + tone * 0.4) * env * 0.55


def hit():
    t = tt(0.9)
    boom = np.sin(2 * np.pi * (40 * t + 60 / 9 * (1 - np.exp(-9 * t)))) * np.exp(-4.5 * t)
    sparkle = sum(np.sin(2 * np.pi * f * t) for f in (1568, 2093, 2637)) * np.exp(-6 * t) * 0.12
    return boom * 0.8 + sparkle


def ding():
    t = tt(0.6)
    return (np.sin(2 * np.pi * 1760 * t) + 0.4 * np.sin(2 * np.pi * 2640 * t)) * np.exp(-7 * t) * 0.25


place(whoosh(), 0.0)                       # title lands
place(pop(), at("friends"))                # "your friends"
place(pop(), at("share"))                  # "share that"
place(riser(), max(0, synth_t - 1.35))     # build into the reveal
place(hit(), synth_t)                      # "Synth"
place(ding(), data["noAds"])               # "no money"
place(ding(), at("no", data["noAds"] + 0.2))  # "no advertisements"
place(pop(), data["cta"])                  # link in bio pill
sfx = sfx / np.abs(sfx).max() * 0.6


def write_wav(path, x):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


write_wav(D / "sfx.wav", sfx)

# Quiet bed (reference keeps music ~-23 dB in gaps): soft chords + light pulse, no drums.
t = np.arange(n) / SR
chords = [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 261.63, 329.63], [196.0, 246.94, 293.66]]
bar = 4 * 60 / 118
bed = np.zeros(n)
for k in range(int(n / SR / bar) + 1):
    i0, i1 = int(k * bar * SR), min(n, int((k + 1) * bar * SR))
    tb = t[i0:i1] - t[i0]
    env = np.minimum(1, tb / 0.3) * np.minimum(1, (bar - tb) / 0.3)
    pulse = 0.75 + 0.25 * np.cos(2 * np.pi * tb / (60 / 118))
    bed[i0:i1] = sum(np.sin(2 * np.pi * f * tb) for f in chords[k % 4]) * env * pulse
bed = bed / np.abs(bed).max() * 0.6
bed[-SR:] *= np.linspace(1, 0, SR)
write_wav(D / "bed.wav", bed)

# Two mixes: SFX only (add an Instagram/TikTok sound in-app) and SFX + quiet bed.
sfx_mix = ("[0:a][1:a]amix=inputs=2:duration=first:normalize=0:weights='1 0.5',"
           "alimiter=limit=0.9[a]")
bed_mix = ("[2:a]volume=-22dB,aformat=channel_layouts=stereo[b];[0:a]asplit=2[v][sc];"
           "[b][sc]sidechaincompress=threshold=0.03:ratio=4:attack=15:release=300[bd];"
           "[v][1:a][bd]amix=inputs=3:duration=first:normalize=0:weights='1 0.5 1',alimiter=limit=0.9[a]")
for name, fc in (("mix_sfx.wav", sfx_mix), ("mix_bed.wav", bed_mix)):
    subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "base.mov"), "-i", str(D / "sfx.wav"), "-i", str(D / "bed.wav"),
                    "-filter_complex", fc, "-map", "[a]", "-ar", str(SR), str(D / name)], check=True)

print(f"kept {len(keep)} pieces -> {DUR}s; reveal {synth_t:.2f}s, cta {data['cta']:.2f}s; {len(captions)} captions")
print(" | ".join(c["text"] for c in captions))
assert DUR < 26 and captions[0]["start"] == 0.0
