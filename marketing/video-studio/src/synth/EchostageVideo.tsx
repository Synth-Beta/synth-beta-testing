import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import data from "./data.json";

// Transparent overlay only (title, captions, link-in-bio). FFmpeg composites it over the
// untouched base.mp4 (synth_final.py), so the footage is never re-decoded by the browser.

const PINK = "#FF2E88";
const FONT = "'Segoe UI', Inter, Arial, sans-serif";
const SHADOW = "0 2px 10px rgba(0,0,0,0.55), 0 0 2px rgba(0,0,0,0.8)";
const HIGHLIGHT = /^(\d|#|Echostage|Glow|D\.C|Miami|Ibiza|Armin|Tiësto|MEDUZA|Synth|George|Acosta|EDM|number|best)/;

type Caption = { start: number; end: number; text: string };

const Title: React.FC<{ t: number }> = ({ t }) => {
  const atCta = t >= data.cta;
  return (
    <div style={{ position: "absolute", top: 210, width: "100%", textAlign: "center", fontFamily: FONT, color: "white", textShadow: SHADOW }}>
      <div style={{ fontSize: 66, fontWeight: 800, lineHeight: 1.08, letterSpacing: -0.5, padding: "0 70px" }}>
        {atCta ? "Find your next show" : "The best club in the world is in D.C."}
      </div>
      <div style={{ fontSize: 34, fontWeight: 600, opacity: 0.92, marginTop: 8 }}>
        {atCta ? "(rate it on Synth)" : "(the Echostage story)"}
      </div>
    </div>
  );
};

const Captions: React.FC<{ t: number; fps: number; frame: number }> = ({ t, fps, frame }) => {
  const c = (data.captions as Caption[]).find((x, i) => t >= (i === 0 ? 0 : x.start) && t < x.end);
  if (!c) return null;
  const pop = spring({ frame: frame - Math.round(c.start * fps), fps, config: { damping: 14, stiffness: 220 } });
  return (
    <div style={{ position: "absolute", top: 1340, width: "100%", textAlign: "center", fontFamily: FONT }}>
      <span style={{ display: "inline-block", transform: `scale(${interpolate(pop, [0, 1], [0.85, 1])})`, fontSize: 64, fontWeight: 800, color: "white", textShadow: SHADOW, padding: "0 60px" }}>
        {c.text.split(" ").map((w, i) => (
          <span key={i} style={{ color: HIGHLIGHT.test(w) ? PINK : "white" }}>{w} </span>
        ))}
      </span>
    </div>
  );
};

const LinkInBio: React.FC<{ t: number; fps: number; frame: number }> = ({ t, fps, frame }) => {
  if (t < data.cta + 1.2) return null;
  const s = spring({ frame: frame - Math.round((data.cta + 1.2) * fps), fps, config: { damping: 12 } });
  return (
    <div style={{ position: "absolute", top: 360, width: "100%", display: "flex", justifyContent: "center", fontFamily: FONT, transform: `scale(${s})` }}>
      <div style={{ background: PINK, color: "white", borderRadius: 999, padding: "22px 56px", fontSize: 54, fontWeight: 900, boxShadow: "0 18px 40px rgba(0,0,0,0.4)" }}>
        Synth · link in bio
      </div>
    </div>
  );
};

export const EchostageVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: "linear-gradient(rgba(0,0,0,0.45), rgba(0,0,0,0) 30%, rgba(0,0,0,0) 70%, rgba(0,0,0,0.35))" }} />
      <Title t={t} />
      <LinkInBio t={t} fps={fps} frame={frame} />
      <Captions t={t} fps={fps} frame={frame} />
    </AbsoluteFill>
  );
};
