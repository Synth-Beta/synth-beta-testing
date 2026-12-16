"""Reel 7 ("which house music are you?"): 5-genre personality list, ~18 s. Look from the 2026-12-11 reference
(cafe rave "ep. 1"): numbered header top-left per point, 2-3 photos cutting in above the head on the spoken words,
chill house bed under the voice. Synth text style from reel 6: white square title box, TikTok Sans 3-word captions.
Writes public/synth7/cut.mov, mix_music.wav (voice + Mixkit "Deep House" bed + SFX), mix_clean.wav (voice + SFX, for an
in-app song) and src/synth7/data.json. Run: python synth7_build.py   then   python synth7_final.py
raw.mov = IMG_3616.MOV re-encoded to 30 fps with PCM audio; raw16.words.json from transcribe.py (medium).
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
D = ROOT / "public" / "synth7"
SFX = ROOT.parents[1] / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
MUSIC, MUSIC_FROM = D / "mk207.mp3", 35.2  # Mixkit #207 "Deep House" (free licence), from its drop at 35 s
FPS, SR = 30, 48000
DROP = (4.5, 8.8)  # restart: "one, deep house... cut that out"
FIX = {"macho": "matcha", "a.m": "a.m.", "tick-tock": "TikTok"}
NUMS = {4.19: "you.", 8.67: "one", 9.73: "you", 11.25: "two", 14.31: "three", 17.83: "four", 21.31: "five"}  # raw start -> fixed word

raw = json.loads((D / "raw16.words.json").read_text(encoding="utf-8"))["words"]
words = []
for w in raw:  # Whisper splits "tick -tock", "a .m": glue the pieces back on
    if words and re.match(r"^[-.,]\w", w["word"]):
        words[-1]["word"] += w["word"]
        words[-1]["end"] = w["end"]
    else:
        words.append(dict(w))
words = [w for w in words if not DROP[0] <= w["start"] < DROP[1] - 0.2]  # Whisper starts the kept "one" at 8.67, its voice at 8.85
words = [w for w in words if not (w["word"] == "a" and 15.9 < w["start"] < 16.1)]  # "discovered (a) black coffee": a hesitation
for i, w in enumerate(words):  # "kind of my house" = "Kettama house"
    if w["word"] == "kind" and words[i + 1]["word"] == "of" and words[i + 2]["word"] == "my":
        words[i:i + 3] = [{"start": w["start"], "end": words[i + 2]["end"], "word": "Kettama"}]
        break
for i, w in enumerate(words):
    num = [v for k, v in NUMS.items() if abs(w["start"] - k) < 0.05]
    if num:
        w["word"], w["num"] = num[0], num[0] != "you" and not num[0].endswith(".")
    elif w["word"].rstrip(".") in ("house", "garage") and words[i - 1]["word"] in ("deep", "tech", "afro", "Kettama", "UK"):
        w["word"] = w["word"].rstrip(".") + ","  # "deep house," ends a caption
    else:
        w["word"] = FIX.get(w["word"].lower(), w["word"])


def wt(word, after=0.0, edge="start"):
    for w in words:
        if w["start"] >= after - 1e-6 and w["word"].lower().strip(",.?!") == word:
            return w[edge]
    raise SystemExit(f"word not found: {word}")


_w = wave.open(str(D / "raw16.wav"))
_x = np.frombuffer(_w.readframes(_w.getnframes()), np.int16).astype(float)
RMS = np.sqrt(np.convolve(_x ** 2, np.ones(160) / 160, "same")[::160])  # 10 ms frames


def onset(t):
    """first 10 ms frame from t on where the voice holds above 150 RMS for 30 ms: skips one-frame mouth clicks"""
    i = int(t * 100)
    while not (RMS[i:i + 3] > 150).all():
        i += 1
    return i / 100 - 0.04


START, END = onset(words[0]["start"] - 0.3), words[-1]["end"] + 0.3
sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mov"), "-af",
                      "silencedetect=n=-36dB:d=0.14", "-f", "null", "-"], capture_output=True, text=True).stderr
SIL = [(s + 0.05, e - 0.04) for s, e in zip(map(float, re.findall(r"silence_start: ([\d.]+)", sil)),
                                              map(float, re.findall(r"silence_end: ([\d.]+)", sil)))] + [DROP]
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


# 1) the talking cut, graded a touch brighter (dim lamp-lit room)
GRADE = "eq=brightness=0.03:contrast=1.06:saturation=1.1:gamma=1.06,unsharp=5:5:0.5"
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
             "loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "cut.mov")], check=True)
dur = round(c, 3)

# 2) the list: header per point, photos popping in on the spoken words
I = "synth7/img/"
points = [
    ("1. deep house", wt("one"), [(wt("journal"), "wm_4628b4a990"), (wt("matcha"), "wm_1bf3110c04"), (wt("matcha") + 0.35, "wm_7c498891ac")]),
    ("2. tech house", wt("two"), [(wt("tech"), "wm_76a776d6f9"), (wt("5"), "wm_4d88ab7dfd")]),
    ("3. afro house", wt("three"), [(wt("black"), "blackcoffee")]),
    ("4. uk garage", wt("four"), [(wt("four"), "wm_7f4c3f4911"), (wt("four"), "wm_8ba88b5b0e")]),
    ("5. kettama house", wt("five", 21), []),  # his photo + two set clips go in base.mov (FFmpeg): video cards
]
list_ = [{"header": h, "at": out_t(at), "photos": [{"at": out_t(p), "src": I + f + ".jpg"} for p, f in ph]}
         for h, at, ph in points]
beats = {"list": out_t(wt("one")), "comment": out_t(wt("comment"))}

# Kettama cards, cut in like the reference (no animation), cascading over each other; slots match HouseVideo.tsx SLOTS
UNEDIT = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos")) / "Unedit"
CW, CH = 380, 285
SLOTS = [(60, 250), (400, 300), (700, 240)]
cards = [(D / "img" / "kettama.jpg", None, out_t(wt("kettama"))),
         (UNEDIT / "snapgram.io_404892957381.mp4", 0.0, out_t(wt("you're"))),
         (UNEDIT / "snapgram.io_404892956310.mp4", 5.5, out_t(wt("comment")))]
cin, cfc, last = [], [], "[0:v]"
for j, (src, ss, at) in enumerate(cards, 1):
    cin += (["-loop", "1", "-i", str(src)] if ss is None else ["-ss", str(ss), "-i", str(src)])
    cfc.append(f"[{j}:v]scale={CW}:{CW}:force_original_aspect_ratio=increase,crop={CW}:{CH},fps={FPS},"
               f"eq=saturation=1.1,setpts=PTS-STARTPTS+{at}/TB[k{j}]")
    cfc.append(f"{last}[k{j}]overlay={SLOTS[j - 1][0]}:{SLOTS[j - 1][1]}:enable='gte(t,{at})':eof_action=repeat[b{j}]")
    last = f"[b{j}]"
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "cut.mov"), *cin, "-filter_complex", ";".join(cfc) + f";{last}format=yuv420p[v]",
                "-map", "[v]", "-t", str(dur), "-c:v", "libx264", "-crf", "14", "-preset", "slow", str(D / "base.mov")], check=True)

# 3) captions: 3 words at a time (or to a comma), lowercase, no animation
W = [{"start": out_t(w["start"]), "end": out_t(w["end"]), "word": w["word"], "num": w.get("num")} for w in words if w["end"] > START and w["start"] < END]
W[0]["start"] = 0.0
caps, cur = [], []
for w in W:
    if cur and w["num"]:  # every list number opens a new caption
        caps.append(cur)
        cur = []
    cur.append(w)
    nxt = W[W.index(w) + 1]["word"] if w is not W[-1] else ""
    if len(cur) == 3 and not nxt.endswith(".") or len(cur) == 4 or re.search(r"[,?!]$|[^.]\.$", w["word"]):
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
captions = [{"start": g[0]["start"], "end": g[-1]["end"], "text": " ".join(x["word"] for x in g).rstrip(",.").lower().replace("5 a.m", "5am")}
            for g in caps]
for x, y in zip(captions, captions[1:]):
    x["end"] = y["start"]
captions[-1]["end"] = dur
(ROOT / "src" / "synth7").mkdir(exist_ok=True)
(ROOT / "src" / "synth7" / "data.json").write_text(
    json.dumps({"duration": dur, "captions": captions, "beats": beats, "list": list_}, indent=1), encoding="utf-8")

# 4) audio: voice at -16, a whoosh on every header, the house bed loud under it
HITS = [("whoosh-2", p["at"], -21) for p in list_]  # photos cut in silently, like the reference
ins, fl = ["-i", str(D / "cut.mov")], []
for j, (f, at, db) in enumerate(HITS, 1):
    ins += ["-i", str(SFX / f"{f}.wav")]
    ms = max(0, int(at * 1000) - (80 if f.startswith("whoosh") else 0))
    fl.append(f"[{j}:a]aresample=48000,aformat=channel_layouts=stereo,volume={db}dB,adelay={ms}|{ms},apad[s{j}]")
sfx = "".join(f"[s{j}]" for j in range(1, len(HITS) + 1))
k = len(HITS) + 1
bed = (f";[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{dur:.3f},volume=-10dB,"
       f"afade=t=out:st={dur - 0.7:.3f}:d=0.7,apad[bed]")
for name, extra, inputs in (("clean", "", ins), ("music", bed, ins + ["-ss", str(MUSIC_FROM), "-i", str(MUSIC)])):
    m = 1 + len(HITS) + (1 if extra else 0)
    graph = ";".join(fl) + extra + f";[0:a]{sfx}{'[bed]' if extra else ''}amix=inputs={m}:duration=first:normalize=0[a]"
    tmp = D / f"mix_{name}_pre.wav"
    subprocess.run([FF, "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[a]", "-c:a", "pcm_s16le", str(tmp)], check=True)
    # one gain to -14 LUFS (platform level) + a limiter: keeps the voice / music balance as mixed
    lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(tmp), "-af", "ebur128",
                                                                     "-f", "null", "-"], capture_output=True, text=True).stderr)[-1])
    subprocess.run([FF, "-v", "error", "-y", "-i", str(tmp), "-af", f"volume={-14 - lufs:.2f}dB,alimiter=limit=0.84:level=false",
                    "-c:a", "pcm_s16le", str(D / f"mix_{name}.wav")], check=True)
    tmp.unlink()
print(f"{n} pieces -> {dur:.2f}s; list at {[p['at'] for p in list_]}")
for c_ in captions:
    print(f"{c_['start']:6.2f} {c_['text']}")
