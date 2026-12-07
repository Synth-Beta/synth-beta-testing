"""Word-level transcript: python transcribe.py <audio_or_video> [model] -> <input>.words.json

Uses faster-whisper on CPU (int8). Models: tiny, base, small (default), medium, large-v3.
Output: [{"start": s, "end": s, "word": "..."}...] plus segments, ready for Remotion captions.
"""
import json
import sys
from pathlib import Path

from faster_whisper import WhisperModel

src = Path(sys.argv[1])
model = WhisperModel(sys.argv[2] if len(sys.argv) > 2 else "small", device="cpu", compute_type="int8")
segments, info = model.transcribe(str(src), word_timestamps=True, vad_filter=True)

words, segs = [], []
for s in segments:
    segs.append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip()})
    for w in s.words or []:
        words.append({"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word.strip()})

out = src.with_suffix(".words.json")
out.write_text(json.dumps({"language": info.language, "segments": segs, "words": words}, indent=1), encoding="utf-8")
print(f"{len(words)} words, language={info.language} -> {out}")
