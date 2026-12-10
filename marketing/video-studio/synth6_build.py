"""Reel 6 ("TWOFACED"): music/artist reel, no Synth plug. No-slop rules (reference 2026-12-09): 3-word captions in a
classic TikTok font, no per-word animation, flat square cards, real footage instead of icons, every pause > ~0.1 s cut.
Layout on the output clock:
  face full    : hook, until "TWOFACED"
  split        : DJ set clip (clip1) in the top half, the speaker's face in the bottom half
  tigres       : the Tigres de la Noche (DC) clip full screen with its set audio, from "I saw them" to "So listen"
  face full    : "so listen to them right now"
Writes public/synth6/base.mov (picture), mix_set.wav (voice + set audio) and mix_clean.wav (voice only, for an in-app
song) and src/synth6/data.json. Run: python synth6_build.py   then   python synth6_final.py
"""
import json
import os
import re
import subprocess
from pathlib import Path

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth6"
SFX = ROOT.parents[1] / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
UNEDIT = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos")) / "Unedit"
CLIP1 = UNEDIT / "SnapInsta.to_AQPMYoJRh_1j3k8T_lzZOJ6fjFYO1mmZuK1zaHufvkJEkwK5XnSPaFZd2Rfa6NggDH587ERqaarV4dqUceBVKZybVoIi5ShJmochkgw.mp4"  # blue/white set
CLIP2 = UNEDIT / "SnapInsta.to_AQOW6RkIHh1BjunQ3zlt9f5eY2dVs8N0xNCHsDXV0or3DjLQXFPAqwF0ybuVK7xvZfQi5ChcGt_W5Qnzknl07pAEz5O78t18vbq9eBI.mp4"  # Tigres DC, orange
CLIP2_FROM = 8.0  # Tigres: start where the crowd + decks are in frame
FPS, SR = 30, 48000
FIX = {"Kenema": "Kettama", "Two-Faced,": "TWOFACED,", "Tigris": "Tigres", "Relaxing": "Relaxin"}

raw = json.loads((D / "raw16.words.json").read_text(encoding="utf-8"))["words"]
words = []
for w in raw:  # Whisper splits "Two -Faced", "300 ,000", "1 .3": glue the pieces back on
    if words and re.match(r"^[-.,]\w", w["word"]):
        words[-1]["word"] += w["word"]
        words[-1]["end"] = w["end"]
    else:
        words.append(dict(w))
for w in words:
    w["word"] = FIX.get(w["word"], w["word"])


def wt(word, after=0.0, edge="start"):
    for w in words:
        if w["start"] >= after - 1e-6 and w["word"].lower().strip(",.?!") == word:
            return w[edge]
    raise SystemExit(f"word not found: {word}")


import wave
import numpy as np
_w = wave.open(str(D / "raw16.wav"))
_x = np.frombuffer(_w.readframes(_w.getnframes()), np.int16).astype(float)
RMS = np.sqrt(np.convolve(_x ** 2, np.ones(160) / 160, "same")[::160])  # 10 ms frames


def onset(t):
    """first 10 ms frame from t on where the voice holds above 150 RMS for 30 ms: skips one-frame mouth clicks / lip smacks"""
    i = int(t * 100)
    while not (RMS[i:i + 3] > 150).all():
        i += 1
    return i / 100 - 0.04


START, END = onset(words[0]["start"] - 0.3), words[-1]["end"] + 0.25
sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mov"), "-af",
                      "silencedetect=n=-36dB:d=0.14", "-f", "null", "-"], capture_output=True, text=True).stderr
SIL = [(s + 0.05, e - 0.04) for s, e in zip(map(float, re.findall(r"silence_start: ([\d.]+)", sil)),
                                              map(float, re.findall(r"silence_end: ([\d.]+)", sil)))]
keep, t = [], START
for s, e in sorted(c for c in SIL if c[1] > START and c[0] < END):
    if s > t:
        keep.append((t, min(s, END)))
    t = max(t, e)
if t < END:
    keep.append((t, END))
keep = [(s, e) for s, e in keep if e - s > 0.04]


def out_t(x):
    c = 0.0
    for s, e in keep:
        if x < e:
            return round(c + max(0.0, x - s), 3)
        c += e - s
    return round(c, 3)


# 1) the talking cut, graded (same pipeline as reels 4-5)
GRADE = "eq=brightness=0.02:contrast=1.06:saturation=1.08:gamma=1.04,unsharp=5:5:0.5"
HA = 0.01
parts, n, c = [], len(keep), 0.0
for i, (s, e) in enumerate(keep):
    f0, f1 = round(c * FPS), round((c + e - s) * FPS)
    sf = round(s * FPS)
    parts.append(f"[0:v]trim=start_frame={sf}:end_frame={sf + f1 - f0},setpts=PTS-STARTPTS[v{i}]")
    parts.append(f"[0:a]atrim={s - (HA if i else 0):.4f}:{e + (HA if i < n - 1 else 0):.4f},asetpts=PTS-STARTPTS[a{i}]")
    c += e - s
al = "[a0]"
for i in range(1, n):
    parts.append(f"{al}[a{i}]acrossfade=d={2 * HA:.3f}:c1=qsin:c2=qsin[y{i}]")
    al = f"[y{i}]"
parts.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,fps={FPS},scale=1080:1920,{GRADE},format=yuv420p[v]")
parts.append(f"{al}aresample=48000,highpass=f=80,acompressor=threshold=-20dB:ratio=2:attack=15:release=200:makeup=1,"
             "loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "cut.mov")], check=True)
dur = round(c, 3)

# 2) beats on the output clock
B = {"split": wt("twofaced") - 0.05, "l300": wt("300,000"), "l13": wt("1.3"), "ineed": wt("i", 21),
     "kettama": wt("kettama", 23), "norelax": wt("no", 26), "yearning": wt("yearning"), "tigres": wt("i", 28),
     "energy": wt("energy"), "back": wt("so", 36)}
beats = {k: out_t(v) for k, v in B.items()}
beats["listen_end"] = out_t(wt("listeners", 20, "end")) + 0.3

# 3) picture: face full -> split (clip1 top / face bottom) -> Tigres full -> face full
a, b, c2 = beats["split"], beats["tigres"], beats["back"]
FACE_Y = 560  # bottom panel = raw rows 560..1520: head, shoulders, hands
top = "scale=1080:1440:force_original_aspect_ratio=increase,crop=1080:960,fps=30,eq=saturation=1.1:contrast=1.05"
full = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,eq=saturation=1.1:contrast=1.05"
fc = (f"[0:v]split=2[face][f2];"
      f"[f2]crop=1080:960:0:{FACE_Y}[bot];"
      f"[1:v]{top},setpts=PTS-STARTPTS+{a}/TB[c1];"
      f"[2:v]trim=start={CLIP2_FROM},{full},setpts=PTS-STARTPTS+{b}/TB[c2];"
      f"[face][c1]overlay=0:0:enable='between(t,{a},{b})':eof_action=repeat[x1];"
      f"[x1][bot]overlay=0:960:enable='between(t,{a},{b})'[x2];"
      f"[x2][c2]overlay=0:0:enable='between(t,{b},{c2})':eof_action=repeat,format=yuv420p[v]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "cut.mov"), "-stream_loop", "1", "-i", str(CLIP1), "-i", str(CLIP2),
                "-filter_complex", fc, "-map", "[v]", "-t", str(dur), "-c:v", "libx264", "-crf", "14", "-preset", "slow",
                str(D / "base.mov")], check=True)

# 4) captions: 3 words at a time, no animation
# only pauses are cut, so every word stays: one Whisper timed inside a cut pause snaps to the next piece
W = [{"start": out_t(w["start"]), "end": out_t(w["end"]), "word": w["word"]} for w in words if w["end"] > START and w["start"] < END]
W[0]["start"] = 0.0
caps, cur = [], []
for w in W:
    cur.append(w)
    if len(cur) == 3 or re.search(r"[.,?!]$", w["word"]):
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
captions = [{"start": g[0]["start"], "end": g[-1]["end"], "text": " ".join(x["word"] for x in g).rstrip(",.").lower()}
            for g in caps]
for x, y in zip(captions, captions[1:]):
    x["end"] = y["start"]
captions[-1]["end"] = dur
(ROOT / "src" / "synth6").mkdir(exist_ok=True)
(ROOT / "src" / "synth6" / "data.json").write_text(json.dumps({"duration": dur, "captions": captions, "beats": beats}, indent=1),
                                                   encoding="utf-8")

# 5) audio. Set audio: clip1 quiet under the split, Tigres louder under its shot and up in the gap before "so listen".
HITS = [("whoosh-2", "split", -18), ("impact-1", "l13", -18), ("whoosh-cine", "tigres", -14)]
ins, fl = ["-i", str(D / "cut.mov")], []
for j, (f, k, db) in enumerate(HITS, 1):
    ins += ["-i", str(SFX / f"{f}.wav")]
    ms = max(0, int(beats[k] * 1000) - (80 if f.startswith("whoosh") else 0))
    fl.append(f"[{j}:a]aresample=48000,aformat=channel_layouts=stereo,volume={db}dB,adelay={ms}|{ms},apad[s{j}]")
sfx = "".join(f"[s{j}]" for j in range(1, len(HITS) + 1))
k = len(HITS) + 1
ins_set = ins + ["-stream_loop", "1", "-i", str(CLIP1), "-ss", str(CLIP2_FROM), "-i", str(CLIP2)]
e1, e2 = beats["energy"] + 0.6, c2
bed = (f";[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{b - a:.3f},volume=-19dB,"
       f"afade=t=in:d=0.3,afade=t=out:st={b - a - 0.3:.3f}:d=0.3,adelay={int(a * 1000)}|{int(a * 1000)},apad[b1]"
       f";[{k + 1}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{c2 - b + 0.4:.3f},"
       f"volume='if(between(t,{e1 - b:.3f},{e2 - b:.3f}),0.6,0.22)':eval=frame,"
       f"afade=t=out:st={c2 - b - 0.1:.3f}:d=0.5,adelay={int(b * 1000)}|{int(b * 1000)},apad[b2]")
for name, extra, inputs in (("clean", "", ins), ("set", bed, ins_set)):
    beds = "[b1][b2]" if extra else ""
    m = 1 + len(HITS) + (2 if extra else 0)
    graph = ";".join(fl) + extra + f";[0:a]{sfx}{beds}amix=inputs={m}:duration=first:normalize=0,volume=2.5dB,alimiter=limit=0.84:level=false[a]"
    subprocess.run([FF, "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[a]", "-c:a", "pcm_s16le",
                    str(D / f"mix_{name}.wav")], check=True)
print(f"{n} pieces -> {dur:.2f}s; beats {beats}")
