import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";
import data from "./data.json";

// Transparent overlay in the style of reference 3: thin regular-weight sans, small lowercase
// captions mid-frame, one big keyword on the reveal. FFmpeg composites it (synth2_final.py).

const { fontFamily } = loadFont("normal", { weights: ["400", "500"], subsets: ["latin"] });
const PINK = "#FF2E88";
const SHADOW = "0 1px 6px rgba(0,0,0,0.45)";
const HIGHLIGHT = /^(spotify|wrapped|live|music|concerts|friends|share|synth|money|advertisements|community)/;

type Caption = { start: number; end: number; text: string };

const Title: React.FC = () => (
  <div style={{ position: "absolute", top: 200, width: "100%", textAlign: "center", fontFamily, fontWeight: 400, fontSize: 63, lineHeight: 1.15, color: "white", textShadow: SHADOW }}>
    Spotify Wrapped,
    <br />
    but for <span style={{ color: PINK }}>live music</span>
  </div>
);

const Captions: React.FC<{ t: number }> = ({ t }) => {
  const c = (data.captions as Caption[]).find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  return (
    <div style={{ position: "absolute", top: 1170, width: "100%", textAlign: "center", fontFamily, fontWeight: 400, fontSize: 40, color: "white", textShadow: SHADOW, padding: "0 90px" }}>
      {c.text.split(" ").map((w, i) => (
        <span key={i} style={{ color: HIGHLIGHT.test(w) ? PINK : "white" }}>{w} </span>
      ))}
    </div>
  );
};

const BigWord: React.FC<{ t: number; fps: number; frame: number; at: number; dur: number; word: string }> = ({ t, fps, frame, at, dur, word }) => {
  if (t < at || t > at + dur) return null;
  const s = spring({ frame: frame - Math.round(at * fps), fps, config: { damping: 13, stiffness: 200 } });
  const fade = interpolate(t, [at + dur - 0.2, at + dur], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", top: 1240, width: "100%", textAlign: "center", fontFamily, fontWeight: 500, fontSize: 120, color: PINK, textShadow: "0 2px 18px rgba(0,0,0,0.7), 0 0 3px rgba(0,0,0,0.6)", opacity: fade, transform: `scale(${interpolate(s, [0, 1], [0.6, 1])})` }}>
      {word}
    </div>
  );
};

const LinkInBio: React.FC<{ t: number; fps: number; frame: number }> = ({ t, fps, frame }) => {
  if (t < data.cta) return null;
  const s = spring({ frame: frame - Math.round(data.cta * fps), fps, config: { damping: 12 } });
  return (
    <div style={{ position: "absolute", top: 1250, width: "100%", display: "flex", justifyContent: "center", fontFamily, transform: `scale(${s})` }}>
      <div style={{ background: PINK, color: "white", borderRadius: 999, padding: "16px 44px", fontSize: 44, fontWeight: 500 }}>
        Synth · link in bio
      </div>
    </div>
  );
};

export const WrappedVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  return (
    <AbsoluteFill>
      <Title />
      <Captions t={t} />
      <BigWord t={t} fps={fps} frame={frame} at={data.reveal} dur={Math.min(1.6, data.noAds - data.reveal - 0.05)} word="synth" />
      <LinkInBio t={t} fps={fps} frame={frame} />
    </AbsoluteFill>
  );
};
