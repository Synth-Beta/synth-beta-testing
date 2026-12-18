# Synth video studio

How we edit Synth TikTok / Instagram reels. Works with or without Claude Code.

## What lives where

- `marketing/video-studio/`: this folder. A Remotion project for motion graphics, plus the Python scripts that cut, grade and mix each reel.
- `~/.claude/skills/ghost-editor/` (your user skills folder, not in this repo): the reel editor (MIT, from github.com/kurbaitaev/ghost-editor). It holds the scripts for takes, captions, SFX and QA, plus the SFX library. Docs are in its `README.md` and `docs/PLAYBOOK.md`.
- `.claude/skills/remotion-*`: Remotion's official skills (from remotion-dev/skills).

Claude Code picks up the skills automatically when you open this repo. Without Claude Code, read each skill's `SKILL.md` as a how-to and run its scripts directly.

## One-time setup

1. Install [ffmpeg](https://ffmpeg.org/download.html), Node 20+ and Python 3.11+.
   - Windows: `winget install Gyan.FFmpeg`.
   - Mac: `brew install ffmpeg`.
2. Install the Python packages:
   ```
   pip install faster-whisper numpy pillow
   ```
3. Install the Remotion packages:
   ```
   cd marketing/video-studio
   npm install
   ```
4. Download the sound effects and music. Git does not store them because of licensing.
   ```
   python ~/.claude/skills/ghost-editor/scripts/library_restore.py --licensed-only
   ```
5. Check the toolchain from Git Bash:
   ```
   bash ~/.claude/skills/ghost-editor/scripts/doctor.sh
   ```

Optional environment variables:
- `FFMPEG`: the path to ffmpeg, if it is not on your PATH.
- `SYNTH_VIDEOS_DIR`: where raw footage and finished reels live. The default is `~/Desktop/Synth-Videos`. Finished reels go into its `Edited/` folder, and the music bed is read from its `Background Music/` folder.

## How a reel is made (the Spotify Wrapped reel, `synth3_*`)

1. Put the raw clip and app screen recordings in `public/synth3/`. This folder is git-ignored.
2. Transcribe to get word timings. This writes `public/synth3/raw.words.json`:
   ```
   python transcribe.py public/synth3/raw.mp4 medium
   ```
3. Build the cut. `python synth3_build.py` does these steps:
   - Cuts pauses and slip-ups with crossfades.
   - Grades the picture.
   - Builds the app-demo inserts.
   - Writes `src/synth3/data.json`.
   - Mixes the SFX.
4. Preview the motion graphics:
   ```
   npm run dev
   ```
   Then open the `Lying` composition.
5. Render the final reel. `python synth3_final.py` renders the graphics as a transparent overlay, puts it on top of the footage with ffmpeg, and writes the mp4s.

Rules we follow:
- Never put the footage inside Remotion: it makes the video shake. Remotion renders only a transparent overlay.
- Start on the first spoken word.
- Use thin Inter captions with pink (#FF2E88) highlights.
- Mix SFX by role: ui -18 dB, whoosh -14 dB, impact -9 dB.
- Listen to every cut on headphones before posting.
