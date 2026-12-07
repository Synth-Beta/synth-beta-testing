"""Cut public/synth/clean.mp4 -> public/synth/base.mp4 and remap word timings -> public/synth/base.words.json.

Removes: the two flubbed takes at the end ("...cut that part out", "...cut that out")
and tightens pauses over 0.45s down to ~0.22s. Audio: 80Hz high-pass, light compression,
loudness -14 LUFS (TikTok/IG level).
"""
import json
import subprocess
from pathlib import Path

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
D = Path(__file__).parent / "public" / "synth"
words = json.loads((D / "clean.words.json").read_text(encoding="utf-8"))["words"]
DURATION = 98.1

# Ranges to remove (seconds, source time).
remove = [
    (0.0, 1.17),  # mic squeak + record-button clicks; voice onset measured at 1.18s (10ms RMS)
    (76.50, 89.20),  # flubbed takes 1 and 2
]
for a, b in zip(words, words[1:]):
    gap = b["start"] - a["end"]
    if gap > 0.45 and not (76.50 <= a["end"] <= 89.20):
        remove.append((a["end"] + 0.12, b["start"] - 0.10))
remove.sort()

keep, t = [], 0.0
for s, e in remove:
    if s > t:
        keep.append((t, s))
    t = max(t, e)
keep.append((t, DURATION))

# Video + audio trims, concatenated. Tiny audio fades at each join avoid clicks.
parts, labels = [], []
for i, (s, e) in enumerate(keep):
    parts.append(f"[0:v]trim={s:.3f}:{e:.3f},setpts=PTS-STARTPTS[v{i}]")
    parts.append(
        f"[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,"
        f"afade=t=in:d=0.02,afade=t=out:st={max(0, e - s - 0.02):.3f}:d=0.02[a{i}]"
    )
    labels.append(f"[v{i}][a{i}]")
parts.append(f"{''.join(labels)}concat=n={len(keep)}:v=1:a=1[v][araw]")
# Same chain as the first version (user preferred it over RNNoise denoising).
parts.append(
    "[araw]highpass=f=80,"
    "acompressor=threshold=-20dB:ratio=3:attack=10:release=150:makeup=2,"
    "loudnorm=I=-14:TP=-1.5:LRA=9[a]"
)
subprocess.run(
    [FF, "-v", "error", "-y", "-i", str(D / "clean.mp4"), "-filter_complex", ";".join(parts),
     "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "16", "-preset", "slow",
     "-c:a", "aac", "-b:a", "192k", "-ar", "48000", str(D / "base.mp4")],
    check=True,
)


def remap(t: float) -> float | None:
    out = 0.0
    for s, e in keep:
        if s <= t <= e:
            return round(out + t - s, 3)
        out += e - s
    return None


mapped = []
for w in words:
    s, e = remap(w["start"]), remap(w["end"])
    if s is None and e is None:
        continue
    mapped.append({"start": s if s is not None else e, "end": e if e is not None else s, "word": w["word"]})
total = round(sum(e - s for s, e in keep), 3)
(D / "base.words.json").write_text(json.dumps({"duration": total, "words": mapped}, indent=1), encoding="utf-8")
print(f"kept {len(keep)} pieces, {total}s (was {DURATION}s), {len(mapped)} words")
# self-check: no flubbed phrase survives
txt = " ".join(w["word"] for w in mapped).lower()
assert "cut that" not in txt, "flubbed take still present"
