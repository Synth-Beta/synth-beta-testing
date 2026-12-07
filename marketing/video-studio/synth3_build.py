"""Reel 3 ("Your Spotify Wrapped is lying to you") -> graded cut with app inserts, caption/beat data, SFX.

Run: python synth3_build.py   then   python synth3_final.py
Times: the phone file's audio starts 0.204 s after its video, so Whisper/RMS times (audio-relative) get +OFF.
"""
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth3"
SFXLIB = ROOT.parents[1] / ".claude" / "skills" / "ghost-editor" / "library" / "sfx"
SR, FPS, OFF = 48000, 30, 0.204


def ff(*args):
    subprocess.run([FF, "-v", "error", "-y", *args], check=True)


# ---- 1. words (Whisper medium from transcribe.py), moved onto the video timeline -----------
words = [{**w, "start": w["start"] + OFF, "end": w["end"] + OFF}
         for w in json.loads((D / "raw.words.json").read_text(encoding="utf-8"))["words"]]
words = [w for w in words if not (w["word"] == "that" and w["start"] < 1.2)]  # the slip "Spotify that Wrapped"
# second "check it out," is the one kept (first one is removed below)
dup = [i for i, w in enumerate(words) if w["word"].startswith("check")]
del words[dup[0]:dup[0] + 3]

# ---- 2. cuts: measured slips + pauses from silencedetect, tightened ---------------------------
START, END = 0.20, 17.66  # keep the real footage after "Together" so the App Store result lands
# Slip cuts. Picture cuts on frames; the voice cuts at exact phoneme boundaries (ASLIP), removing the same length
# (<= 11 ms local offset). Found on a 10 ms voicing/formant track of the raw audio (audio s = timeline s - OFF):
# "Spotify" runs to ~0.60 (earlier outs break it), "that" persists in clips starting <= 0.76, clean "Wrapped" from
# 0.78; the 30 ms crossfade must finish before the w, so in = 0.763. Second "check" starts ~13.31 (in = 13.27).
SLIPS = [(24 / FPS, 29 / FPS),    # "that" (5 frames = 0.167 s)
         (391 / FPS, 404 / FPS),  # "check it out," said twice
         (15.55, 15.90)]              # long breath before "Synth Live Music Together"
sil = subprocess.run([FF, "-hide_banner", "-nostats", "-i", str(D / "raw.mp4"), "-af",
                      "silencedetect=n=-38dB:d=0.15", "-f", "null", "-"], capture_output=True, text=True).stderr
starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", sil)]
ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", sil)]
remove = [(0.0, START)] + SLIPS + [(s + 0.07, e - 0.06) for s, e in zip(starts, ends) if s > START and e < END]
keep, t = [], 0.0
for s, e in sorted(remove):
    if s > t:
        keep.append((t, s))
    t = max(t, e)
keep.append((t, END))
ASLIP = {24 / FPS: 0.596 + OFF, 29 / FPS: 0.763 + OFF, 391 / FPS: 12.840 + OFF, 404 / FPS: 13.270 + OFF}
# snap to the frame grid so picture and voice cut at the same times
keep = [(round(s * FPS) / FPS, round(e * FPS) / FPS) for s, e in keep]
keep = [(s, e) for s, e in keep if e - s > 0.02]

# Light grade (user asked for better lighting): lift, a touch of contrast/sat, soft vignette; 720p -> 1080 lanczos.
GRADE = ("scale=1080:1920:flags=lanczos,eq=brightness=0.03:contrast=1.07:saturation=1.10:gamma=1.04,"
         "colorbalance=rs=-0.02:bs=0.02:rm=-0.02,unsharp=5:5:0.6,vignette=angle=PI/5,format=yuv420p")
# Joins: audio crossfades 30 ms (no dip mid-word), picture dissolves 4 frames (softens the jump).
# Each piece is lengthened by half the overlap on each inner side, so the total length and sync don't change.
HA, HV = 0.015, 2 / FPS
parts, n = [], len(keep)
for i, (s, e) in enumerate(keep):
    vs, ve = s - (HV if i else 0), e + (HV if i < n - 1 else 0)
    sa, ea = next((v for k, v in ASLIP.items() if abs(k - s) < 1e-6), s), next((v for k, v in ASLIP.items() if abs(k - e) < 1e-6), e)
    as_, ae = sa - (HA if i else 0), ea + (HA if i < n - 1 else 0)
    parts.append(f"[0:v]trim={vs - 0.5 / FPS:.6f}:{ve - 0.5 / FPS:.6f},setpts=PTS-STARTPTS,fps={FPS},settb=1/{FPS}[v{i}]")
    parts.append(f"[0:a]atrim={as_:.4f}:{ae:.4f},asetpts=PTS-STARTPTS[a{i}]")
vl, al, run = "[v0]", "[a0]", keep[0][1] - keep[0][0] + HV
for i in range(1, n):
    seg = keep[i][1] - keep[i][0] + HV * (2 if i < n - 1 else 1)
    parts.append(f"{vl}[v{i}]xfade=transition=fade:duration={2 * HV:.6f}:offset={run - 2 * HV:.6f}[x{i}]")
    parts.append(f"{al}[a{i}]acrossfade=d={2 * HA:.3f}:c1=qsin:c2=qsin[y{i}]")
    vl, al, run = f"[x{i}]", f"[y{i}]", run - 2 * HV + seg
parts.append(f"{vl}copy[vc];{al}anull[araw]")
parts.append(f"[vc]fps={FPS},{GRADE}[v]")
parts.append("[araw]aresample=48000,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=10:release=150:makeup=2,"
             "loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000,aformat=channel_layouts=stereo[a]")
ff("-i", str(D / "raw.mp4"), "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]",
   "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le", "-ar", str(SR), str(D / "cut.mov"))
TAIL = 0.7  # held last frame (and silence) so the end card reads; no black at the loop point
DUR = round(sum(e - s for s, e in keep) + TAIL, 3)


def remap(t):
    out = 0.0
    for s, e in keep:
        if t < s:
            return round(out, 3)
        if t <= e:
            return round(out + t - s, 3)
        out += e - s
    return round(out, 3)


FIX = {"wrapped": "Wrapped", "synth": "Synth", "Synth.": "Synth.", "iOS": "iOS"}
W = [{"start": remap(w["start"]), "end": remap(w["end"]), "word": FIX.get(w["word"], w["word"])} for w in words]
W = [w for w in W if w["end"] > 0 and w["start"] < DUR]
W[0]["start"] = 0.0


def at(word, after=0.0):
    for w in W:
        if w["start"] >= after and w["word"].lower().strip(",.?!") == word:
            return w["start"]
    raise SystemExit(f"anchor not found: {word}")


# ---- 3. app section: three shots of the screen recording under the voice -------------------------
A0 = at("it", at("that") + 0.1) - 0.06          # "It shows you..."
B0 = at("who") - 0.05                          # "who you've gone with"
C0 = at("and", B0) - 0.04                      # "and so much more"
A1 = at("it's", C0) - 0.04                     # "It's called Synth" -> back to the face
dA, dB, dC = B0 - A0, C0 - B0, A1 - C0


def mask(path, w, h, r, ring=0):
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
    im.save(path)


CARD_A, CARD_B, CARD_C = (700, 1423), (1000, 829), (860, 998)
mask(D / "mA.png", *CARD_A, 46)
mask(D / "mB.png", *CARD_B, 40)
mask(D / "mC.png", *CARD_C, 40)
BUB = 300
mask(D / "mF.png", BUB, BUB, BUB // 2)
ring = Image.new("RGBA", (BUB + 16, BUB + 16), (0, 0, 0, 0))
ImageDraw.Draw(ring).ellipse((0, 0, BUB + 15, BUB + 15), outline=(255, 46, 136, 255), width=8)
ring.save(D / "ring.png")
# demo 2 (profile -> reviews) carries A and B; demo 1 keeps the Interested tap for "so much more"
ff("-ss", "8.0", "-i", str(D / "app2.mp4"), "-frames:v", "1", str(D / "appB.png"))

ease = lambda d, y0, y1: f"'if(lt(t,{d}),{y1}+({y0}-{y1})*pow(1-t/{d},3),{y1})'"  # ease-out slide
AX, AY = 190, 150
BX, BY = 40, 420
CX, CY = 110, 250
fc = [
    # background: the speaker, blurred and darkened, under every shot
    f"[0:v]trim={A0:.4f}:{A1:.4f},setpts=PTS-STARTPTS,split=2[bgsrc][facesrc]",
    "[bgsrc]scale=270:480,boxblur=12:2,scale=1080:1920,eq=brightness=-0.22:saturation=0.8[bg]",
    # A: profile scrolling into the reviews shelf (demo 2, 0.2 -> 3.6 s), speed fitted to the shot
    f"[8:v]trim=0.2:3.6,setpts=(PTS-STARTPTS)*{dA / 3.4:.4f},fps={FPS},crop=1206:2452:0:170,"
    f"scale={CARD_A[0]}:{CARD_A[1]},format=rgba[a0];[a0][3:v]alphamerge[aC]",
    # B: freeze at 8.0 s on the review's "ATTENDED WITH Sam Loiterstein", slow push-in
    f"[2:v]crop=1206:1000:0:1510,scale=2000:1658,loop=loop={int(dB * FPS) + 2}:size=1:start=0,"
    f"zoompan=z='1+0.0022*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:fps={FPS}:s={CARD_B[0]}x{CARD_B[1]},"
    f"format=rgba[b0];[b0][4:v]alphamerge[bC]",
    # C: event page, the Interested tap lands 0.45 s in
    f"[1:v]trim={6.83 - 0.45:.3f}:{6.83 - 0.45 + dC + 0.1:.3f},setpts=PTS-STARTPTS,fps={FPS},crop=1206:1400:0:170,"
    f"scale={CARD_C[0]}:{CARD_C[1]},format=rgba[c0];[c0][5:v]alphamerge[cC]",
    # face bubble (speaker stays on screen), pink ring
    f"[facesrc]crop=760:760:160:540,scale={BUB}:{BUB},format=rgba[f0];[f0][6:v]alphamerge[fC]",
    f"[bg][aC]overlay=x={AX}:y={ease(0.28, 1920, AY)}:enable='lt(t,{dA:.4f})'[s1]",
    f"[bC]setpts=PTS+{dA:.4f}/TB[bCd]",
    f"[s1][bCd]overlay=x={BX}:y='{BY}':eof_action=pass:enable='between(t,{dA:.4f},{dA + dB:.4f})'[s2]",
    f"[cC]setpts=PTS+{dA + dB:.4f}/TB[cCd]",
    f"[s2][cCd]overlay=x={CX}:y={CY}:eof_action=pass:enable='gte(t,{dA + dB:.4f})'[s3]",
    f"[s3][fC]overlay=x=744:y=1300[s4]",
    f"[s4][7:v]overlay=x=736:y=1292,format=yuv420p[v]",
]
ff("-i", str(D / "cut.mov"), "-i", str(D / "app.mp4"), "-i", str(D / "appB.png"),
   "-i", str(D / "mA.png"), "-i", str(D / "mB.png"), "-i", str(D / "mC.png"), "-i", str(D / "mF.png"),
   "-i", str(D / "ring.png"), "-i", str(D / "app2.mp4"), "-filter_complex", ";".join(fc), "-map", "[v]", "-t", f"{A1 - A0:.4f}",
   "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-r", str(FPS), str(D / "appsec.mov"))
# splice: face [0, A0] + app section + face [A1, end]; audio stays the untouched cut
ff("-i", str(D / "cut.mov"), "-i", str(D / "appsec.mov"), "-filter_complex",
   f"[0:v]trim=0:{A0:.4f},setpts=PTS-STARTPTS[p];[0:v]trim={A1:.4f},setpts=PTS-STARTPTS[q];"
   f"[p][1:v][q]concat=n=3:v=1:a=0,tpad=stop_mode=clone:stop_duration=1.0[v];[0:a]apad[a]",
   "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-c:a", "pcm_s16le",
   "-t", f"{DUR:.3f}", str(D / "base.mov"))

# ---- 4. captions: 2-4 word chunks, lowercase ----------------------------------------------
caps, cur = [], []
for w in W:
    cur.append(w)
    txt = " ".join(x["word"] for x in cur)
    if len(cur) == 4 or re.search(r"[.,?!]$", w["word"]) or len(txt) > 22:
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
merged = []
for c in caps:  # no lone one-word chunks ("with", "store"): join them to the chunk before
    if merged and len(c) == 1 and len(merged[-1]) <= 4:
        merged[-1] = merged[-1] + c
    else:
        merged.append(c)
caps = merged
captions = [{"start": c[0]["start"], "end": c[-1]["end"], "text": " ".join(x["word"] for x in c).rstrip(",.").lower()}
            for c in caps]
for a, b in zip(captions, captions[1:]):
    a["end"] = b["start"]
captions[-1]["end"] = DUR

data = {
    "duration": DUR,
    "captions": captions,
    "words": W,
    "lying": at("lying"),
    "missing": at("missing"),
    "stat": at("stat"),
    "concerts": at("concerts"),
    "app": at("app"),
    "appStart": A0, "bStart": B0, "cStart": C0, "appEnd": A1,
    "tap": C0 + 0.45,
    "synth": at("synth", A1),
    "bio": at("bio"),
    "search": at("search"),
    "typeStart": at("synth", at("store")),
    "together": at("together"),
    "hlB": [32, 272, 962, 557],  # "ATTENDED WITH" panel inside card B (card px, before the push)
    "cards": {"A": [AX, AY, *CARD_A], "B": [BX, BY, *CARD_B], "C": [CX, CY, *CARD_C]},
}
(ROOT / "src/synth3").mkdir(exist_ok=True)
(ROOT / "src/synth3/data.json").write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")


# ---- 5. sound effects from the ghost-editor library (levels by role, vs voice peak ~ -1.5 dBFS) ---------
def load(name):
    tmp = D / f"_sfx_{name}.wav"
    ff("-i", str(SFXLIB / f"{name}.wav"), "-ac", "1", "-ar", str(SR), str(tmp))
    with wave.open(str(tmp)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
    return x / (np.abs(x).max() + 1e-9)


LEVEL = {"ui": -18, "whoosh": -14, "impact": -9, "glitch": -13, "riser": -17}
n = int((DUR + 1) * SR)
sfx = np.zeros(n)
events = []


def place(name, t, role, max_len=None):
    x = load(name)
    if max_len:
        x = x[: int(max_len * SR)]
        x[-int(0.05 * SR):] *= np.linspace(1, 0, int(0.05 * SR))
    i = max(0, int(t * SR))
    sfx[i:i + len(x)] += (x * 10 ** (LEVEL[role] / 20))[: n - i]
    events.append((round(t, 2), name, role))


riser = load("riser-1")
place("tech-digital-whoosh", 0.0, "whoosh")                # Wrapped card lands
place("tech-glitch-1", data["lying"], "glitch")            # "lying" glitch
for k in range(3):                                         # stat rows tick in
    place(("pop-1", "pop-2", "pop-3")[k], data["missing"] + 0.12 + k * 0.22, "ui")
place("tech-ui-error", data["stat"], "ui")                 # the missing stat: ???
place("click-1", data["concerts"], "ui")                   # ??? grows
place("riser-1", max(0, A0 - len(riser) / SR), "riser")    # build into the app
place("whoosh-2", A0 - 0.08, "whoosh")                     # shot A slides up
place("shutter-1", B0, "ui")                               # shot B freeze (attended with)
place("whoosh-1", C0 - 0.05, "whoosh")                     # shot C
place("tech-ui-confirm", data["tap"], "ui")                # Interested tap
place("impact-1", data["synth"], "impact")                 # "Synth"
place("ding-1", data["synth"] + 0.05, "ui")
place("pop-2", data["bio"], "ui")                          # link in bio pill
place("tech-keyboard-burst", data["typeStart"], "ui", max_len=data["together"] + 0.3 - data["typeStart"])
place("ding-1", data["together"] + 0.35, "ui")             # App Store result
sfx = np.clip(sfx, -0.95, 0.95)


def write_wav(path, x):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


write_wav(D / "sfx.wav", sfx)
sfx_mix = "[0:a][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89[a]"
bed_mix = ("[2:a]atrim=0:40,volume=-21dB,aformat=channel_layouts=stereo,afade=t=out:st=" + f"{DUR - 0.8:.2f}" + ":d=0.8[b];"
           "[0:a]asplit=2[v][sc];[b][sc]sidechaincompress=threshold=0.03:ratio=5:attack=15:release=300[bd];"
           "[v][1:a][bd]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.89[a]")
music = next((VIDEOS / "Background Music").glob("*.mp3"))
for name, fc_a in (("mix_sfx.wav", sfx_mix), ("mix_bed.wav", bed_mix)):
    ff("-i", str(D / "base.mov"), "-i", str(D / "sfx.wav"), "-i", str(music), "-filter_complex", fc_a,
       "-map", "[a]", "-ar", str(SR), str(D / name))

print(f"kept {len(keep)} pieces -> {DUR}s; app {A0:.2f}-{A1:.2f} (A {dA:.2f} B {dB:.2f} C {dC:.2f}); synth {data['synth']:.2f}")
print(" | ".join(c["text"] for c in captions))
for e in events:
    print("  sfx", e)
assert 14 < DUR < 18 and min(dA, dB, dC) > 0.5, (DUR, dA, dB, dC)
