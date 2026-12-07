"""Render the transparent "Wrapped" overlay and composite over public/synth2/base.mov with FFmpeg.

Outputs (Synth-Videos/Edited):
  IMG_3553_final.mp4      voice + sound effects (add an Instagram/TikTok sound in-app)
  IMG_3553_final_bed.mp4  voice + sound effects + quiet music bed
"""
import subprocess
from pathlib import Path

import os
FF = os.environ.get("FFMPEG", "ffmpeg")  # set FFMPEG if ffmpeg is not on PATH
VIDEOS = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos"))
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth2"
OVERLAY = ROOT / "out" / "wrapped_overlay.mov"
OUTDIR = VIDEOS / "Edited"

subprocess.run(
    ["npx", "remotion", "render", "Wrapped", str(OVERLAY), "--codec=prores", "--prores-profile=4444",
     "--pixel-format=yuva444p10le", "--image-format=png", "--muted", "--log=error"],
    check=True, cwd=ROOT, shell=True,
)
for name, audio in (("IMG_3553_final.mp4", "mix_sfx.wav"), ("IMG_3553_final_bed.mp4", "mix_bed.wav")):
    subprocess.run(
        [FF, "-v", "error", "-y", "-i", str(D / "base.mov"), "-i", str(OVERLAY), "-i", str(D / audio),
         "-filter_complex", "[0:v][1:v]overlay=0:0:eof_action=pass:format=auto[v]",
         "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(OUTDIR / name)],
        check=True,
    )
    print("wrote", OUTDIR / name)
