"""Measure every reference in public/refs: pacing, cuts, look, audio. Writes refs/report.json."""
import json
import re
import subprocess
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
D = Path(__file__).parent / "public" / "refs"
model = WhisperModel("small", device="cpu", compute_type="int8")


def ff(args):
    return subprocess.run([FF, "-hide_banner", "-nostats", *args], capture_output=True, text=True).stderr


report = {}
for v in sorted(D.glob("r*.mp4")):
    name = v.stem
    dur = float(re.search(r"Duration: (\d+):(\d+):([\d.]+)", ff(["-i", str(v)])).groups()[2]) + 60 * int(
        re.search(r"Duration: \d+:(\d+)", ff(["-i", str(v)])).group(1))

    # transcript
    segs, _ = model.transcribe(str(v), word_timestamps=True, vad_filter=True)
    words = [w for s in segs for w in s.words]
    text = " ".join(w.word.strip() for w in words)
    speech = sum(w.end - w.start for w in words)
    first3 = " ".join(w.word.strip() for w in words if w.start < 3.0)
    gaps = [b.start - a.end for a, b in zip(words, words[1:])]

    # cuts: scene changes
    sc = ff(["-i", str(v), "-vf", "select='gt(scene,0.32)',showinfo", "-an", "-f", "null", "-"])
    cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", sc)]

    # look: brightness, saturation, warmth (V-U chroma balance), contrast
    st = ff(["-i", str(v), "-vf", "fps=2,signalstats,metadata=print", "-an", "-f", "null", "-"])
    def avg(key):
        vals = [float(x) for x in re.findall(rf"lavfi\.signalstats\.{key}=([\d.]+)", st)]
        return round(float(np.mean(vals)), 1) if vals else None
    yavg, ylow, yhigh = avg("YAVG"), avg("YLOW"), avg("YHIGH")
    look = {"brightness_0_255": yavg, "contrast_range": round(yhigh - ylow, 1), "saturation": avg("SATAVG"),
            "warmth_V_minus_U": round(avg("VAVG") - avg("UAVG"), 1)}

    # audio: loudness, bed level in speech gaps, sharp non-speech hits
    I = float(re.search(r"I:\s+(-?[\d.]+) LUFS", ff(["-i", str(v), "-af", "ebur128", "-f", "null", "-"])).group(1))
    raw = subprocess.run([FF, "-v", "error", "-i", str(v), "-vn", "-ac", "1", "-ar", "22050", "-f", "s16le", "-"],
                         capture_output=True).stdout
    x = np.frombuffer(raw, np.int16) / 32768
    sr = 22050
    gap_lv = []
    for a, b in zip(words, words[1:]):
        if b.start - a.end > 0.15:
            seg = x[int(a.end * sr):int(b.start * sr)]
            if len(seg):
                gap_lv.append(20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9))
    hop, n = 441, 1024
    fr = np.lib.stride_tricks.sliding_window_view(x, n)[::hop] * np.hanning(n)
    S = np.abs(np.fft.rfft(fr, axis=1))
    f = np.fft.rfftfreq(n, 1 / sr)
    tot = S.sum(1)
    hi = S[:, f > 5000].sum(1) / (tot + 1e-9)
    flux = np.maximum(0, np.diff(np.log(tot + 1e-6)))
    hits = [i * hop / sr for i in range(2, len(flux) - 2)
            if flux[i] == flux[i - 2:i + 3].max() and flux[i] > 1.4 and hi[i + 1] > 0.25]

    report[name] = {
        "duration_s": round(dur, 1),
        "words_per_min": round(len(words) / dur * 60),
        "talk_ratio": round(speech / dur, 2),
        "long_pauses_over_0.5s": sum(g > 0.5 for g in gaps),
        "hook_first_3s": first3,
        "first_word_at_s": round(words[0].start, 2) if words else None,
        "cuts": len(cuts),
        "seconds_per_cut": round(dur / (len(cuts) + 1), 1),
        "cut_times": [round(c, 1) for c in cuts][:40],
        "look": look,
        "loudness_LUFS": I,
        "music_bed_dB_in_gaps": round(float(np.median(gap_lv)), 1) if gap_lv else None,
        "sfx_like_hits": len(hits),
        "sfx_hit_times": [round(h, 1) for h in hits][:40],
        "transcript": text,
    }
    print(name, json.dumps({k: v for k, v in report[name].items() if k not in ("transcript", "cut_times", "sfx_hit_times")}, default=float))

(D / "report.json").write_text(json.dumps(report, indent=1, default=float), encoding="utf-8")
