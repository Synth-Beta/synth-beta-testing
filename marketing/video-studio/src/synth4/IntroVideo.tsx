import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

// Transparent overlay for reel 4 (who I am / why I'm doing this). Authentic edit: captions only, plus the
// Synth icon once when the app is named. Same caption type as reels 2-3. FFmpeg composites it (synth4_final.py).

const { fontFamily } = loadFont("normal", { weights: ["400", "600"], subsets: ["latin"] });
const PINK = "#FF2E88";
const HIGHLIGHT = /^(synth|live|music|concert|ticket|community|together|follow|daily)/;

type Caption = { start: number; end: number; text: string };
export type IntroData = { duration: number; captions: Caption[]; synth: number };

const Captions: React.FC<{ t: number; captions: Caption[] }> = ({ t, captions }) => {
  const c = captions.find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  return (
    <div style={{ position: "absolute", top: 1560, width: "100%", textAlign: "center", fontFamily, fontWeight: 400,
      fontSize: 44, color: "white", textShadow: "0 2px 8px rgba(0,0,0,0.75), 0 0 2px rgba(0,0,0,0.6)", padding: "0 110px",
      WebkitTextStroke: "7px rgba(0,0,0,0.6)", paintOrder: "stroke fill" }}>
      {c.text.split(" ").map((w, i) => (
        <span key={i} style={{ color: HIGHLIGHT.test(w) ? PINK : "white" }}>{w} </span>
      ))}
    </div>
  );
};

const SynthIcon: React.FC<{ t: number; f: number; fps: number; at: number }> = ({ t, f, fps, at }) => {
  const end = at + 1.8;
  if (t < at || t > end) return null;
  const s = spring({ frame: f - Math.round(at * fps), fps, config: { damping: 10, stiffness: 200 } });
  const out = interpolate(t, [end - 0.2, end], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", top: 1380, width: "100%", display: "flex", justifyContent: "center", opacity: out }}>
      <Img src={staticFile("synth3_icon.png")} style={{ width: 150, height: 150, borderRadius: 34,
        boxShadow: "0 8px 30px rgba(0,0,0,0.45)", transform: `scale(${s})` }} />
    </div>
  );
};

// Title card in the top band (below the TikTok/Reels top UI, above the hair), on screen the whole reel.
const Title: React.FC<{ text: string; f: number; fps: number }> = ({ text, f, fps }) => {
  const s = spring({ frame: f, fps, config: { damping: 14, stiffness: 180 } });
  return (
    <div style={{ position: "absolute", top: 300, width: "100%", display: "flex", justifyContent: "center",
      transform: `scale(${interpolate(s, [0, 1], [0.85, 1])})`, opacity: s }}>
      <div style={{ background: "white", color: "black", fontFamily, fontWeight: 600, fontSize: 52, lineHeight: 1.2,
        padding: "14px 30px", borderRadius: 16, maxWidth: 820, textAlign: "center", boxShadow: "0 6px 24px rgba(0,0,0,0.25)" }}>
        {text}
      </div>
    </div>
  );
};

export const IntroVideo: React.FC<{ data: IntroData; title?: string }> = ({ data, title }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  return (
    <AbsoluteFill>
      {title ? <Title text={title} f={f} fps={fps} /> : null}
      <SynthIcon t={t} f={f} fps={fps} at={data.synth} />
      <Captions t={t} captions={data.captions} />
    </AbsoluteFill>
  );
};
