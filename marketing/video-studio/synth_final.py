"""Render the transparent Remotion overlay and composite it over public/synth/base.mp4 with FFmpeg.

The footage is decoded once by FFmpeg (no browser seeking), so it stays as smooth as the source.
Output: Synth-Videos/Edited/IMG_3534_final.mp4 (voice only; add Instagram/TikTok audio in-app).
"""
import subprocess
from pathlib import Path

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
ROOT = Path(__file__).parent
OVERLAY = ROOT / "out" / "overlay.mov"
OUT = VIDEOS / "Edited" / "IMG_3534_final.mp4"

subprocess.run(
    ["npx", "remotion", "render", "Echostage", str(OVERLAY), "--codec=prores", "--prores-profile=4444",
     "--pixel-format=yuva444p10le", "--image-format=png", "--muted", "--log=error"],
    check=True, cwd=ROOT, shell=True,
)
subprocess.run(
    [FF, "-v", "error", "-y", "-i", str(ROOT / "public/synth/base.mp4"), "-i", str(OVERLAY),
     "-filter_complex", "[0:v][1:v]overlay=0:0:eof_action=pass:format=auto[v]",
     "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p",
     "-c:a", "copy", "-movflags", "+faststart", str(OUT)],
    check=True,
)
print("wrote", OUT)
