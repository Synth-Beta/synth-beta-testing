"""Reel 8 ("your concert bucket list, ranked"): unscripted Synth bucket-list pitch, same look as reel 7 (white title box,
numbered header top-left per feature, TikTok Sans 3-word captions, Mixkit "Deep House" bed loud under a lower voice).
Pauses cut, then 1.1x (pitch kept). Reuses HouseVideo.tsx (photos empty).
Writes public/synth8/cut.mov, mix_music.wav, mix_clean.wav and src/synth8/data.json.
Run: python synth8_build.py   then   python synth8_final.py
raw.mov = IMG_3628.MOV re-encoded to 30 fps with PCM audio; raw16.words.json from transcribe.py (medium).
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
D = ROOT / "public" / "synth8"
SFX = Path.home() / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
# Blessings (Calvin Harris & Clementine Douglas), the user's own file; trending on TikTok (516K / 240K views, Dec 2026).
# The kick returns at 73.94 s after a short silent break: the song starts so that drop lands on the Synth logo.
MUSIC, DROP = Path.home() / "Desktop" / "Synth-Videos" / "Background Music" / "Blessings_-_Calvin_Harris._(mp3.pm).mp3", 73.94
FPS, SR, SPEED = 30, 48000, 1.1

raw = json.loads((D / "raw16.words.json").read_text(encoding="utf-8"))["words"]
words = []
for w in raw:  # Whisper splits "pre -sale": glue the pieces back on
    if words and re.match(r"^[-.,]\w", w["word"]):
        words[-1]["word"] += w["word"]
        words[-1]["end"] = w["end"]
    else:
        words.append(dict(w))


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


# 1) the talking cut, graded, 1.1x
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
parts.append("".join(f"[v{i}]" for i in range(n)) +
             f"concat=n={n}:v=1:a=0,setpts=PTS/{SPEED},fps={FPS},scale=1080:1920,{GRADE},format=yuv420p[v]")
parts.append(f"{al}atempo={SPEED},aresample=48000,highpass=f=80,acompressor=threshold=-20dB:ratio=2:attack=15:release=200:makeup=1,"
             "loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "raw.mov"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "cut.mov")], check=True)
dur = round(c / SPEED, 3)

# 2) one header per feature, cut in on the sentence that starts it; app screens / photos cut in on the words
# (head top ~y 560 here, so smaller cards than reel 7). Screens: reel 3's Synth screen recordings, cropped.
I = "synth8/img/"
points = [
    ("", wt("artists"), [(wt("artists"), "blackcoffee"), (wt("live"), "kettama")]),
    ("", wt("synth"), [(wt("synth"), "logo")]),
    ("1. ranked bucket list", wt("synth", 8), [(wt("bucket", 9), "p_bucket")]),
    ("2. pre-sale alerts", wt("plus"), [(wt("notifications"), "p_notif"), (wt("selling"), "p_event")]),
    ("3. shows like your taste", wt("and", 20), [(wt("similar"), "p_chrislake"), (wt("events"), "p_lsd"),
                                                (wt("music", 26), "p_pigeons")]),
    ("synth \u00b7 link in bio", wt("so", 28), [(wt("synth", 28), "logo")]),
]
from PIL import Image as _Im
def ext(name):  # the logo is a transparent png, everything else jpg
    return name + (".png" if (ROOT / "public" / I / (name + ".png")).exists() else ".jpg")
def fit(name, H=310, maxw=900):
    # one picture at a time, its own aspect, centred between the header (ends ~y 235) and the head (~y 560)
    w, h = _Im.open(ROOT / "public" / I / ext(name)).size
    bw = min(round(w / h * H), maxw); bh = round(bw * h / w)
    return [(1080 - bw) // 2, 240 + (H - bh) // 2, bw, bh]
def photo(at, name):
    # app screens: inside an iPhone frame on the left, beside the head (the 52K "vibe-coded" founder reel's layout);
    # the logo: an app-icon tile + wordmark (HouseVideo draws it); artist photos: flat, centred above the head
    if name == "logo":
        return dict(at=out_t(at), src=I + "synth_mark.png", kind="logo", box=[0, 270, 1080, 220])
    if name.startswith("p_"):
        return dict(at=out_t(at), src=I + name + ".jpg", kind="phone", box=[30, 240, 300, 618])
    return dict(at=out_t(at), src=I + ext(name), box=fit(name))
list_ = [{"header": h, "at": out_t(at), "photos": [photo(*p) for p in ph]} for h, at, ph in points]
MUSIC_FROM = DROP - list_[1]["photos"][0]["at"]
CARD = {"w": 330, "h": 248, "slots": [[40, 250], [375, 290], [710, 240]]}

# 3) captions: 3 words at a time (or to a sentence end), lowercase, no animation
W = [{"start": out_t(w["start"]), "end": out_t(w["end"]), "word": w["word"]} for w in words if w["end"] > START and w["start"] < END]
W[0]["start"] = 0.0
caps, cur = [], []
for w in W:
    cur.append(w)
    if len(cur) == 3 or re.search(r"[,.?!]$", w["word"]):
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
captions = [{"start": g[0]["start"], "end": g[-1]["end"], "text": " ".join(x["word"] for x in g).rstrip(",.").lower()}
            for g in caps]
for x, y in zip(captions, captions[1:]):
    x["end"] = y["start"]
captions[-1]["end"] = dur
(ROOT / "src" / "synth8").mkdir(exist_ok=True)
(ROOT / "src" / "synth8" / "data.json").write_text(
    json.dumps({"duration": dur, "captions": captions, "beats": {}, "list": list_, "card": CARD, "single": True}, indent=1), encoding="utf-8")

# 4) audio: voice at -16, a whoosh on every header, the house bed loud under it; one gain to -14 LUFS at the end
HITS = [("whoosh-2", p["at"], -21) for p in list_ if p["header"]]
ins, fl = ["-i", str(D / "cut.mov")], []
for j, (f, at, db) in enumerate(HITS, 1):
    ins += ["-i", str(SFX / f"{f}.wav")]
    ms = max(0, int(at * 1000) - 80)
    fl.append(f"[{j}:a]aresample=48000,aformat=channel_layouts=stereo,volume={db}dB,adelay={ms}|{ms},apad[s{j}]")
sfx = "".join(f"[s{j}]" for j in range(1, len(HITS) + 1))
k = len(HITS) + 1
# bed ~-20 LUFS (a touch above reel 7's Mixkit bed), ducked ~4 dB by the voice so it swells in every gap
bed = (f";[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{dur:.3f},volume=-6.8dB,"
       f"afade=t=out:st={dur - 0.7:.3f}:d=0.7,apad[bed0];[vk]aformat=channel_layouts=stereo[vk2];"
       f"[bed0][vk2]sidechaincompress=threshold=0.04:ratio=3:attack=20:release=400:makeup=1[bed]")
for name, extra, inputs in (("clean", "", ins), ("music", bed, ins + ["-ss", str(MUSIC_FROM), "-i", str(MUSIC)])):
    m = 1 + len(HITS) + (1 if extra else 0)
    split = "[0:a]asplit[v][vk];" if extra else "[0:a]anull[v];"
    graph = split + ";".join(fl) + extra + f";[v]{sfx}{'[bed]' if extra else ''}amix=inputs={m}:duration=first:normalize=0[a]"
    tmp = D / f"mix_{name}_pre.wav"
    subprocess.run([FF, "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[a]", "-c:a", "pcm_s16le", str(tmp)], check=True)
    lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(tmp), "-af", "ebur128",
                                                                     "-f", "null", "-"], capture_output=True, text=True).stderr)[-1])
    subprocess.run([FF, "-v", "error", "-y", "-i", str(tmp), "-af", f"volume={-14 - lufs:.2f}dB,alimiter=limit=0.84:level=false",
                    "-c:a", "pcm_s16le", str(D / f"mix_{name}.wav")], check=True)
    tmp.unlink()
print(f"{n} pieces -> {dur:.2f}s at {SPEED}x; headers at {[p['at'] for p in list_]}")
for c_ in captions:
    print(f"{c_['start']:6.2f} {c_['text']}")
