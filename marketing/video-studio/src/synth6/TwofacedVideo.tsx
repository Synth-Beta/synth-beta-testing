import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/TikTokSans";

// Transparent overlay for reel 6 (TWOFACED). No-slop rules from the 2026-12-09 reference: classic TikTok font,
// 3-word captions with no per-word animation, flat square cards, things cut in instead of popping.
// The picture layout (face / split / Tigres full) is already in base.mov (synth6_build.py); this only adds type.

const { fontFamily } = loadFont("normal", { weights: ["600", "800"], subsets: ["latin"] });
const GREEN = "#1ED760";

type Caption = { start: number; end: number; text: string };
export type TwofacedData = { duration: number; captions: Caption[]; beats: Record<string, number> };

const stroke: React.CSSProperties = { WebkitTextStroke: "8px black", paintOrder: "stroke fill",
  textShadow: "0 3px 10px rgba(0,0,0,0.6)" };
const label: React.CSSProperties = { background: "white", color: "black", fontFamily, fontWeight: 800, fontSize: 44,
  padding: "8px 20px" };

const Captions: React.FC<{ t: number; captions: Caption[]; top: number }> = ({ t, captions, top }) => {
  const c = captions.find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  return (
    <div style={{ position: "absolute", top, width: "100%", textAlign: "center", fontFamily, fontWeight: 800,
      fontSize: 58, color: "white", padding: "0 90px", ...stroke }}>{c.text}</div>
  );
};

const Title: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ position: "absolute", top: 250, width: "100%", display: "flex", justifyContent: "center" }}>
    <div style={{ ...label, fontSize: 50, padding: "12px 26px", maxWidth: 860, textAlign: "center", lineHeight: 1.15 }}>{text}</div>
  </div>
);

// "300,000 -> 1.3 million monthly listeners": a flat black card over the top panel
const Listeners: React.FC<{ t: number; b: Record<string, number> }> = ({ t, b }) => {
  if (t < b.l300 || t >= b.listen_end) return null;
  const big = t >= b.l13;
  return (
    <div style={{ position: "absolute", top: 0, left: 0, width: 1080, height: 960, background: "#0b0b0b",
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontFamily, paddingTop: 140 }}>
      <div style={{ color: big ? GREEN : "white", fontWeight: 800, fontSize: big ? 230 : 190, letterSpacing: -6, lineHeight: 1 }}>
        {big ? "1.3M" : "300K"}
      </div>
      <div style={{ color: "#bbb", fontWeight: 600, fontSize: 44, marginTop: 18 }}>monthly listeners on spotify</div>
    </div>
  );
};

// song / context labels, bottom-left of the top panel, one at a time
const Labels: React.FC<{ t: number; b: Record<string, number> }> = ({ t, b }) => {
  const steps: [number, string][] = [[b.ineed, "“I Need You”"], [b.kettama, "Kettama · Boiler Room"],
    [b.norelax, "“No Relaxin”"], [b.yearning, "“Yearning”"]];
  const cur = steps.filter(([at]) => t >= at).pop();
  if (!cur || t >= b.tigres) return null;
  return <div style={{ position: "absolute", left: 50, top: 850, ...label }}>{cur[1]}</div>;
};

export const TwofacedVideo: React.FC<{ data: TwofacedData; title: string }> = ({ data, title }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const b = data.beats;
  const split = t >= b.split && t < b.tigres;
  return (
    <AbsoluteFill>
      <Listeners t={t} b={b} />
      <Labels t={t} b={b} />
      {t >= b.tigres && t < b.back ? (
        <div style={{ position: "absolute", top: 420, width: "100%", display: "flex", justifyContent: "center" }}>
          <div style={label}>Tigres de la Noche · DC</div>
        </div>
      ) : null}
      {t < b.split ? <Title text={title} /> : null}
      {/* split: captions sit on the seam between the set and the face; full shots: on the chest */}
      <Captions t={t} captions={data.captions} top={split ? 925 : 1500} />
    </AbsoluteFill>
  );
};
