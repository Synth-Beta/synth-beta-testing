"""Reel 4 ("who I am / why I'm doing this"): authentic edit. Jump cuts on pauses, the repeated "in general" and
"every day" removed, light grade, captions only (+ the Synth icon once). Two orders:
  hook     : the ticket question first ("why is it so hard to get one single concert ticket..."), then the intro
  straight : as recorded
Run: python synth4_build.py   then   python synth4_final.py
raw.mov is the phone file with its audio moved to pts 0 (aresample first_pts=0), so audio == video timeline.
Whisper ran on the original audio stream, which started 0.192 s late: word times get +OFF.
"""
import json
import os
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth4"
SFX = ROOT.parents[1] / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
FPS, OFF, SR = 30, 0.192, 48000
FIX = {"Tash": "Tej", "Syn.": "Synth.", "Syn": "Synth"}


def ff(*args):
    subprocess.run([FF, "-v", "error", "-y", *args], check=True)


words = [{"start": w["start"] + OFF, "end": w["end"] + OFF, "word": FIX.get(w["word"].strip(), w["word"].strip())}
         for w in json.loads((D / "raw16.words.json").read_text(encoding="utf-8"))["words"]]

# 10 ms RMS of the timeline-aligned voice, to put mid-phrase cuts in the quietest spot near a word boundary
wf = wave.open(str(D / "t16.wav"))
x = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(float)
HOP = 160
rms = np.sqrt(np.convolve(x ** 2, np.ones(320) / 320, "same")[::HOP])


def quiet(t, span=0.08):
    i0, i1 = int((t - span) * 100), int((t + span) * 100)
    return (i0 + int(np.argmin(rms[i0:i1]))) / 100


def wt(word, after=0.0, edge="start"):
    for w in words:
        if w["start"] >= after - 1e-6 and w["word"].lower().strip(",.?!") == word:
            return w[edge]
    raise SystemExit(f"word not found: {word}")


END = words[-1]["end"] + 0.35
Q0 = quiet(wt("why", 18))                         # "Because | why is it so hard..."
Q1 = quiet((wt("music", 24, "end") + wt("and", 24)) / 2)   # "...enjoy live music? | And if you..."
I1 = quiet((wt("music", 17, "end") + wt("because", 17)) / 2)  # "...loves live music. | Because"
START = wt("hey") - 0.06
# filler repeats: (cut out, cut in) at the quietest point of each boundary
CUTS = [(quiet(wt("in", 8)), quiet(wt("called", 8))),          # "my app [in general] called Synth"
        (quiet(wt("in", 12.9)), quiet(wt("the", 13.5))),       # "marketing about my app [in general.] The whole"
        (quiet(wt("every", 30)), quiet(wt("about", 31))),      # "daily content [every day] about live music"
        (quiet(wt("in", 32.3)), quiet(wt("of", 32.8)))]        # "live music [in general] of any type"

sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mov"), "-af",
                      "silencedetect=n=-36dB:d=0.18", "-f", "null", "-"], capture_output=True, text=True).stderr
SIL = [(s + 0.10, e - 0.08) for s, e in zip(map(float, re.findall(r"silence_start: ([\d.]+)", sil)),
                                              map(float, re.findall(r"silence_end: ([\d.]+)", sil)))]


def pieces(a, b):
    """Keep [a, b] minus filler cuts and trimmed pauses."""
    out, t = [], a
    for s, e in sorted(c for c in CUTS + SIL if c[1] > a and c[0] < b):
        if s > t:
            out.append((t, min(s, b)))
        t = max(t, e)
    if t < b:
        out.append((t, b))
    return [(s, e) for s, e in out if e - s > 0.04]


ORDERS = {"hook": pieces(Q0, Q1) + pieces(START, I1) + pieces(Q1, END),
          "straight": pieces(START, END)}

GRADE = ("scale=1080:1920:flags=lanczos,eq=brightness=0.025:contrast=1.05:saturation=1.06:gamma=1.03,"
         "unsharp=5:5:0.5,format=yuv420p")
HA = 0.01  # audio pieces overlap 20 ms (crossfade), each lengthened by HA on inner sides: total length unchanged


def build(name, keep):
    parts, n, c = [], len(keep), 0.0
    for i, (s, e) in enumerate(keep):
        # picture: frames from the cumulative output clock, so sync never drifts more than half a frame
        f0, f1 = round(c * FPS), round((c + e - s) * FPS)
        sf = round(s * FPS)
        parts.append(f"[0:v]trim=start_frame={sf}:end_frame={sf + f1 - f0},setpts=PTS-STARTPTS[v{i}]")
        parts.append(f"[0:a]atrim={s - (HA if i else 0):.4f}:{e + (HA if i < n - 1 else 0):.4f},asetpts=PTS-STARTPTS[a{i}]")
        c += e - s
    al = "[a0]"
    for i in range(1, n):
        parts.append(f"{al}[a{i}]acrossfade=d={2 * HA:.3f}:c1=qsin:c2=qsin[y{i}]")
        al = f"[y{i}]"
    parts.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,fps={FPS},{GRADE}[v]")
    parts.append(f"{al}aresample=48000,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=10:release=150:makeup=2,"
                 "loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
    ff("-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
       "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / f"cut_{name}.mov"))
    dur = round(c, 3)

    # words onto the output clock; words in removed spans are dropped
    W, c = [], 0.0
    for s, e in keep:
        for w in words:
            mid = (w["start"] + w["end"]) / 2
            if s <= mid < e:
                W.append({"start": round(c + max(w["start"], s) - s, 3), "end": round(c + min(w["end"], e) - s, 3), "word": w["word"]})
        c += e - s
    W[0]["start"] = 0.0
    if name == "hook":  # the question opens the reel: capitalise its first word
        W[0]["word"] = W[0]["word"].capitalize()

    caps, cur = [], []
    for w in W:
        cur.append(w)
        if len(cur) == 4 or re.search(r"[.,?!]$", w["word"]) or len(" ".join(x["word"] for x in cur)) > 22:
            caps.append(cur)
            cur = []
    if cur:
        caps.append(cur)
    merged = []
    for g in caps:
        if merged and len(g) == 1 and len(merged[-1]) <= 4:
            merged[-1] += g
        else:
            merged.append(g)
    captions = [{"start": g[0]["start"], "end": g[-1]["end"], "text": " ".join(x["word"] for x in g).rstrip(",.").lower()}
                for g in merged]
    for a, b in zip(captions, captions[1:]):
        a["end"] = b["start"]
    captions[-1]["end"] = dur
    synth = next(w["start"] for w in W if w["word"].lower().startswith("synth"))
    data = {"duration": dur, "captions": captions, "synth": synth}
    (ROOT / "src" / "synth4" / f"data_{name}.json").write_text(json.dumps(data, indent=1), encoding="utf-8")

    # one soft pop under the Synth icon, nothing else (authentic)
    ff("-i", str(D / f"cut_{name}.mov"), "-i", str(SFX / "pop-2.wav"),
       "-filter_complex", f"[1:a]volume=-18dB,adelay={int(synth * 1000)}|{int(synth * 1000)},apad[p];"
       f"[0:a][p]amix=inputs=2:duration=first:normalize=0,volume=2.5dB,alimiter=limit=0.84:level=false[a]", "-map", "[a]", "-c:a", "pcm_s16le", str(D / f"mix_{name}.wav"))
    print(f"{name}: {n} pieces -> {dur:.2f}s, synth at {synth:.2f}")


for k, v in ORDERS.items():
    build(k, v)
