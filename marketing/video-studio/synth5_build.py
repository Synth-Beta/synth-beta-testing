"""Reel 5 ("why are concert tickets so expensive?"): trendy edit. Starts on the first word, ends on the last,
pauses trimmed, light grade, then a 1.1x speed-up (pitch kept). Motion graphics + SFX on the spoken beats:
price ticker, fee receipt, bots / pre-sale queue / SOLD OUT, "what if" reset, Synth icon + "worth it?".
Run: python synth5_build.py   then   python synth5_final.py
raw.mov = IMG_3590.MOV with PCM audio; audio starts at 0, so Whisper times are already on the video clock.
"""
import json
import os
import re
import subprocess
from pathlib import Path

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth5"
SFX = ROOT.parents[1] / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
FPS, SR, SPEED = 30, 48000, 1.1
FIX = {"synth": "Synth"}

words = [{"start": w["start"], "end": w["end"], "word": FIX.get(w["word"], w["word"])}
         for w in json.loads((D / "raw16.words.json").read_text(encoding="utf-8"))["words"]]


def wt(word, after=0.0, edge="start"):
    for w in words:
        if w["start"] >= after - 1e-6 and w["word"].lower().strip(",.?!$") == word:
            return w[edge]
    raise SystemExit(f"word not found: {word}")


START, END = words[0]["start"] - 0.05, words[-1]["end"] + 0.25   # no dead space before or after the talking

sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mov"), "-af",
                      "silencedetect=n=-36dB:d=0.18", "-f", "null", "-"], capture_output=True, text=True).stderr
SIL = [(s + 0.08, e - 0.06) for s, e in zip(map(float, re.findall(r"silence_start: ([\d.]+)", sil)),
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
    """raw time -> final (sped-up) output time"""
    c = 0.0
    for s, e in keep:
        if x < e:
            return round((c + max(0.0, x - s)) / SPEED, 3)
        c += e - s
    return round(c / SPEED, 3)


GRADE = ("scale=1080:1920:flags=lanczos,eq=brightness=0.02:contrast=1.06:saturation=1.08:gamma=1.04,"
         "unsharp=5:5:0.5,format=yuv420p")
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
parts.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,setpts=PTS/{SPEED},fps={FPS},{GRADE}[v]")
parts.append(f"{al}atempo={SPEED},aresample=48000,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=10:release=150:makeup=2,"
             "loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "cut.mov")], check=True)
dur = round(c / SPEED, 3)

# captions on the output clock (2-4 words, lowercase, lone words merged back)
W = []
for w in words:
    mid = (w["start"] + w["end"]) / 2
    if any(s <= mid < e for s, e in keep):
        W.append({"start": out_t(w["start"]), "end": out_t(w["end"]), "word": w["word"]})
W[0]["start"] = 0.0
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

# beats, keyed to the spoken words
B = {
    # $149 and $200 onsets from the RMS (Whisper merged "89 149")
    "pricing": wt("dynamic"), "p89": wt("89"), "p149": 12.92, "p200": 14.35, "fees": wt("fees"),
    "f1": wt("facility"), "f2": wt("venue"), "f3": wt("ticket", 19), "f4": wt("service"), "f5": wt("fee", 21.4), "f5b": wt("fee", 22.5), "f5c": wt("fee", 23.2),
    "bots": wt("bots"), "wait": wt("two"), "boom": wt("boom"), "double": wt("double"),
    "whatif": wt("what", 33), "half": wt("half"), "synth": wt("synth"), "worth": wt("worth"), "end": words[-1]["end"],
}
beats = {k: out_t(v) for k, v in B.items()}
(ROOT / "src" / "synth5").mkdir(exist_ok=True)
(ROOT / "src" / "synth5" / "data.json").write_text(json.dumps({"duration": dur, "captions": captions, "beats": beats}, indent=1),
                                                   encoding="utf-8")

# SFX on the beats: (file, beat, dB)
HITS = [("whoosh-2", "pricing", -16), ("tick-1", "p89", -12), ("tick-1", "p149", -12), ("kaching-1", "p200", -14),
        ("cc0-paper-flip", "fees", -12)] + [("kaching-1", f"f{i}", -17) for i in range(1, 6)] + [
        ("kaching-1", "f5b", -15), ("kaching-1", "f5c", -13), ("impact-2", "f5c", -20),
        ("tech-glitch-1", "bots", -16), ("typing-1", "wait", -24), ("impact-1", "boom", -12), ("cc0-error-beep", "double", -18),
        ("whoosh-3", "whatif", -15), ("ding-1", "half", -16), ("pop-2", "synth", -12), ("tech-ui-confirm", "worth", -16)]
ins, fl = ["-i", str(D / "cut.mov")], []
for j, (f, b, db) in enumerate(HITS, 1):
    ins += ["-i", str(SFX / f"{f}.wav")]
    ms = max(0, int(beats[b] * 1000) - (60 if f.startswith("whoosh") else 0))
    fl.append(f"[{j}:a]aresample=48000,aformat=channel_layouts=stereo,volume={db}dB,adelay={ms}|{ms},apad[s{j}]")
fl.append("[0:a]" + "".join(f"[s{j}]" for j in range(1, len(HITS) + 1)) +
          f"amix=inputs={len(HITS) + 1}:duration=first:normalize=0,volume=2.5dB,alimiter=limit=0.84:level=false[a]")
subprocess.run([FF, "-v", "error", "-y", *ins, "-filter_complex", ";".join(fl), "-map", "[a]", "-c:a", "pcm_s16le",
                str(D / "mix.wav")], check=True)
print(f"{n} pieces -> {dur:.2f}s at {SPEED}x; beats {beats}")
