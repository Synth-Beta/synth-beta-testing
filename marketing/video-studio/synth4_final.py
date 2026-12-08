"""Render reel 4's transparent caption overlay and composite it over the graded cut with FFmpeg.

Outputs (Synth-Videos/Edited):
  Intro_authentic_hook.mp4      ticket question first, then the intro  (recommended)
  Intro_authentic_straight.mp4  as recorded
"""
import os
import subprocess
from pathlib import Path

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth4"
OUTDIR = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos")) / "Edited"

import sys
for name, comp in [x for x in (("hook", "IntroHook"), ("straight", "IntroStraight")) if len(sys.argv) < 2 or x[0] in sys.argv[1:]]:
    overlay = ROOT / "out" / f"intro_{name}_overlay.mov"
    subprocess.run(["npx", "remotion", "render", comp, str(overlay), "--codec=prores", "--prores-profile=4444",
                    "--pixel-format=yuva444p10le", "--image-format=png", "--muted", "--log=error"],
                   check=True, cwd=ROOT, shell=True)
    out = OUTDIR / f"Intro_authentic_{name}.mp4"
    subprocess.run([FF, "-v", "error", "-y", "-i", str(D / f"cut_{name}.mov"), "-i", str(overlay), "-i", str(D / f"mix_{name}.wav"),
                    "-filter_complex", "[0:v][1:v]overlay=0:0:eof_action=pass:format=auto[v]",
                    "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out)], check=True)
    print("wrote", out)
