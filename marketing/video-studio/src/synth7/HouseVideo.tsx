import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/TikTokSans";

// Transparent overlay for reel 7 (which house music are you?). Look from the 2026-12-11 reference: a numbered header
// top-left per point and photos cutting in above the head on the spoken word; Synth text from reel 6 (white square
// title box, TikTok Sans 3-word captions, no per-word animation). The cut + grade are in cut.mov (synth7_build.py).

const { fontFamily } = loadFont("normal", { weights: ["600", "800"], subsets: ["latin"] });

type Caption = { start: number; end: number; text: string };
type Point = { header: string; at: number; photos: { at: number; src: string }[] };
export type HouseData = { duration: number; captions: Caption[]; beats: Record<string, number>; list: Point[] };

const stroke: React.CSSProperties = { WebkitTextStroke: "8px black", paintOrder: "stroke fill",
  textShadow: "0 3px 10px rgba(0,0,0,0.6)" };
const label: React.CSSProperties = { background: "white", color: "black", fontFamily, fontWeight: 800, fontSize: 46,
  padding: "8px 20px" };

// photo slots above the head (face starts ~y 620): cascading cards like the cafe reference, flat, square corners.
// Each photo cuts in on its word and stays until the header changes; no animation. Same slots as synth7_build.py.
const SLOTS = [{ left: 60, top: 250 }, { left: 400, top: 300 }, { left: 700, top: 240 }];

const Photo: React.FC<{ src: string; slot: number }> = ({ src, slot }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", ...SLOTS[slot], width: 380, height: 285, objectFit: "cover" }} />
);

export const HouseVideo: React.FC<{ data: HouseData; title: string }> = ({ data, title }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const { list } = data;
  const i = list.filter((p) => t >= p.at).length - 1;
  const cur = i >= 0 ? list[i] : null;
  const cap = data.captions.find((x) => t >= x.start && t < x.end);
  return (
    <AbsoluteFill>
      {t < list[0].at ? (
        <div style={{ position: "absolute", top: 250, width: "100%", display: "flex", justifyContent: "center" }}>
          <div style={{ ...label, fontSize: 54, padding: "12px 26px", maxWidth: 860, textAlign: "center", lineHeight: 1.15 }}>{title}</div>
        </div>
      ) : null}
      {cur ? (
        <>
          <div style={{ position: "absolute", left: 60, top: 160, ...label }}>{cur.header}</div>
          {cur.photos.filter((p) => t >= p.at).map((p, k) => <Photo key={p.src} src={p.src} slot={cur.photos.length === 1 ? 1 : k} />)}
        </>
      ) : null}
      {cap ? (
        <div style={{ position: "absolute", top: 1500, width: "100%", textAlign: "center", fontFamily, fontWeight: 800,
          fontSize: 58, color: "white", padding: "0 90px", ...stroke }}>{cap.text}</div>
      ) : null}
    </AbsoluteFill>
  );
};
