"""Render reel 6's transparent overlay (Twofaced) and composite it over base.mov with FFmpeg.
Outputs (Synth-Videos/Edited):
  Twofaced.mp4        voice + the DJ sets' own audio under it
  Twofaced_clean.mp4  voice + SFX only, to add a TWOFACED song in the TikTok / Instagram app
"""
import os
import subprocess
from pathlib import Path

FF = os.environ.get("FFMPEG", "ffmpeg")
ROOT = Path(__file__).parent
D = ROOT / "public" / "synth6"
OUTDIR = Path(os.environ.get("SYNTH_VIDEOS_DIR", Path.home() / "Desktop" / "Synth-Videos")) / "Edited"

overlay = ROOT / "out" / "twofaced_overlay.mov"
subprocess.run(["npx", "remotion", "render", "Twofaced", str(overlay), "--codec=prores", "--prores-profile=4444",
                "--pixel-format=yuva444p10le", "--image-format=png", "--muted", "--log=error"],
               check=True, cwd=ROOT, shell=True)
for mix, name in (("set", "Twofaced"), ("clean", "Twofaced_clean")):
    out = OUTDIR / f"{name}.mp4"
    subprocess.run([FF, "-v", "error", "-y", "-i", str(D / "base.mov"), "-i", str(overlay), "-i", str(D / f"mix_{mix}.wav"),
                    "-filter_complex", "[0:v][1:v]overlay=0:0:eof_action=pass:format=auto[v]",
                    "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out)], check=True)
    print("wrote", out)
