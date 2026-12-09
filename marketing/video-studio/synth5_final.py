"""Render reel 5's transparent overlay (Tickets) and composite it over the graded cut with FFmpeg.
Output: Synth-Videos/Edited/Tickets_expensive.mp4
"""
import os
import subprocess
from pathlib import Path

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth5"
OUTDIR = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos")) / "Edited"

overlay = ROOT / "out" / "tickets_overlay.mov"
subprocess.run(["npx", "remotion", "render", "Tickets", str(overlay), "--codec=prores", "--prores-profile=4444",
                "--pixel-format=yuva444p10le", "--image-format=png", "--muted", "--log=error"],
               check=True, cwd=ROOT, shell=True)
out = OUTDIR / "Tickets_expensive.mp4"
subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "cut.mov"), "-i", str(overlay), "-i", str(D / "mix.wav"),
                "-filter_complex", "[0:v][1:v]overlay=0:0:eof_action=pass:format=auto[v]",
                "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out)], check=True)
print("wrote", out)
