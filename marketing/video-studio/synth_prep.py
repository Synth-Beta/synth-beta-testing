"""base.words.json -> src/synth/data.json: caption chunks (2-3 words), section changes, pop-up cards."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parent
words = json.loads((ROOT / "public/synth/base.words.json").read_text(encoding="utf-8"))
W, DUR = words["words"], words["duration"]

# Whisper mishearings -> what was said.
FIX = {"Ecostage": "Echostage", "Armand": "Armin", "Van": "van", "Beeren": "Buuren", "Tiesto": "Tiësto",
       "Georgia": "George", "Costa.": "Acosta.", "stint,": "Synth,", "tech": "Tik", "talk.": "Tok.",
       "Medusa": "MEDUZA", "mainstreamed": "mainstream", "poppin'": "poppin'"}
for w in W:
    core = w["word"]
    for k, v in FIX.items():
        if core == k or core.rstrip(",.?") == k:
            w["word"] = core.replace(k, v) if core != k else v
            break
# "tech talk" -> "TikTok" as one word
for i in range(len(W) - 1):
    if W[i]["word"] == "Tik" and W[i + 1]["word"].startswith("Tok"):
        W[i]["word"], W[i]["end"] = "TikTok" + W[i + 1]["word"][3:], W[i + 1]["end"]
        W[i + 1]["word"] = ""
W = [w for w in W if w["word"]]
# Whisper splits "D.C." into "D" + ".C." -> merge any token starting with "."
for i in range(len(W) - 1, 0, -1):
    if W[i]["word"].startswith("."):
        W[i - 1]["word"] += W[i]["word"]
        W[i - 1]["end"] = W[i]["end"]
        del W[i]
for i in range(1, len(W) - 1):
    if W[i]["word"] == "said" and W[i - 1]["word"] == "DJ":
        W[i]["word"] = "set"
    if W[i]["word"] == "and" and W[i - 1]["word"] == "app" and W[i + 1]["word"].startswith("Synth"):
        W[i - 1]["word"], W[i]["word"] = "app,", ""
W = [w for w in W if w["word"]]

caps, cur = [], []
for w in W:
    cur.append(w)
    text = " ".join(x["word"] for x in cur)
    if len(cur) == 3 or re.search(r"[.,?!]$", w["word"]) or len(text) > 16:
        caps.append(cur)
        cur = []
if cur:
    caps.append(cur)
captions = [{"start": c[0]["start"], "end": c[-1]["end"], "text": " ".join(x["word"] for x in c).rstrip(",")} for c in caps]
for a, b in zip(captions, captions[1:]):
    a["end"] = max(a["end"], min(b["start"], a["end"] + 0.4))  # hold through tiny gaps


def at(phrase: str, after: float = 0) -> float:
    p = phrase.lower().split()
    for i in range(len(W) - len(p) + 1):
        if W[i]["start"] >= after and all(W[i + j]["word"].lower().strip(",.?'") .startswith(p[j]) for j in range(len(p))):
            return W[i]["start"]
    raise SystemExit(f"anchor not found: {phrase}")


sections = [
    {"start": 0, "label": None},
    {"start": at("in 1999"), "label": "Club Glow"},
    {"start": at("and then in 2012"), "label": "Echostage"},
    {"start": at("that in 2017"), "label": "#1"},
    {"start": at("my first time"), "label": "my first rave"},
    {"start": at("so if you want to discover"), "label": None},
]
cards = [
    {"start": at("in 1999"), "dur": 3.2, "kicker": "Miami · WMC", "big": "1999", "sub": "George Acosta → D.C."},
    {"start": at("armin"), "dur": 3.0, "kicker": "Club Glow brought", "big": "Armin van Buuren", "sub": "+ Tiësto to D.C."},
    {"start": at("and then in 2012"), "dur": 3.0, "kicker": "Est.", "big": "2012", "sub": "Echostage opens"},
    {"start": at("that in 2017"), "dur": 4.6, "kicker": "Top 100 Clubs", "big": "#8 → #1", "sub": "2017 → 2021"},
    {"start": at("25 years"), "dur": 2.6, "kicker": "", "big": "25 years", "sub": "of trust with DJs"},
    {"start": at("when i saw"), "dur": 3.0, "kicker": "My first rave · 2024", "big": "MEDUZA", "sub": "@ Echostage"},
]
cta = at("so if you want to discover")
data = {"duration": DUR, "captions": captions, "sections": sections, "cards": cards, "cta": cta}
(ROOT / "src/synth").mkdir(exist_ok=True)
(ROOT / "src/synth/data.json").write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
print(len(captions), "captions; sections at", [round(s["start"], 1) for s in sections], "; cta", round(cta, 1))
print(" | ".join(c["text"] for c in captions))
