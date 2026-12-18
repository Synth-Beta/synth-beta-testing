import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/TikTokSans";

// Transparent overlay for reel 7 (which house music are you?). Look from the 2026-12-11 reference: a numbered header
// top-left per point and photos cutting in above the head on the spoken word; Synth text from reel 6 (white square
// title box, TikTok Sans 3-word captions, no per-word animation). The cut + grade are in cut.mov (synth7_build.py).

const { fontFamily } = loadFont("normal", { weights: ["600", "800"], subsets: ["latin"] });

type Caption = { start: number; end: number; text: string };
type Box = [number, number, number, number]; // left, top, width, height
type Point = { header: string; at: number; photos: { at: number; src: string; box?: Box; kind?: string }[] };
// card: optional card size + slots for a reel whose head sits higher (reel 8); reel 7 uses the defaults
export type HouseData = { duration: number; captions: Caption[]; beats: Record<string, number>; list: Point[];
  card?: { w: number; h: number; slots: [number, number][] }; single?: boolean };

const stroke: React.CSSProperties = { WebkitTextStroke: "8px black", paintOrder: "stroke fill",
  textShadow: "0 3px 10px rgba(0,0,0,0.6)" };
const label: React.CSSProperties = { background: "white", color: "black", fontFamily, fontWeight: 800, fontSize: 46,
  padding: "8px 20px" };

// photo slots above the head (face starts ~y 620): cascading cards like the cafe reference, flat, square corners.
// Each photo cuts in on its word and stays until the header changes; no animation. Same slots as synth7_build.py.
const CARD = { w: 380, h: 285, slots: [[60, 250], [400, 300], [700, 240]] as [number, number][] };

const Photo: React.FC<{ src: string; box: Box }> = ({ src, box: [left, top, width, height] }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", left, top, width, height, objectFit: "cover" }} />
);

// reel 8 logo: the app icon (pink S on a black rounded tile) + "Synth" wordmark, like the Luma / Mobbin tiles in the
// 52K founder reel; one spring pop on the word (the music's drop), then still.
const Logo: React.FC<{ src: string; top: number; at: number }> = ({ src, top, at }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - Math.round(at * fps), fps, config: { damping: 11, stiffness: 190 } });
  return (
    <div style={{ position: "absolute", top, width: "100%", display: "flex", justifyContent: "center", alignItems: "center",
      gap: 28, transform: `scale(${interpolate(s, [0, 1], [0.4, 1])})`, opacity: Math.min(1, s * 3) }}>
      <div style={{ width: 200, height: 200, borderRadius: 46, background: "#0b0b0b", display: "flex", alignItems: "center",
        justifyContent: "center", boxShadow: "0 10px 30px rgba(0,0,0,0.45)", border: "2px solid rgba(255,255,255,0.08)" }}>
        <Img src={staticFile(src)} style={{ width: 132, height: 132 }} />
      </div>
      <div style={{ fontFamily, fontWeight: 800, fontSize: 120, color: "white", letterSpacing: -3, ...stroke,
        WebkitTextStroke: "6px black" }}>Synth</div>
    </div>
  );
};

// reel 8 app screens: a plain black iPhone frame, no animation (hard cut like the photos)
const Phone: React.FC<{ src: string; box: Box }> = ({ src, box: [left, top, width, height] }) => (
  <div style={{ position: "absolute", left, top, width, height, padding: 10, background: "#050505", borderRadius: 50,
    boxShadow: "0 14px 40px rgba(0,0,0,0.5)", border: "2px solid #2a2a2a", boxSizing: "border-box" }}>
    <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 40, display: "block" }} />
  </div>
);

export const HouseVideo: React.FC<{ data: HouseData; title: string }> = ({ data, title }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const { list } = data;
  const card = data.card ?? CARD;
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
          {cur.header ? <div style={{ position: "absolute", left: 60, top: 160, ...label }}>{cur.header}</div> : null}
          {cur.photos.filter((p) => t >= p.at).slice(data.single ? -1 : 0).map((p, k) => {
            const [l, tp] = card.slots[cur.photos.length === 1 ? 1 : k];
            if (p.kind === "logo") return <Logo key={p.src + p.at} src={p.src} top={p.box?.[1] ?? 270} at={p.at} />;
            if (p.kind === "phone" && p.box) return <Phone key={p.src} src={p.src} box={p.box} />;
            return <Photo key={p.src} src={p.src} box={p.box ?? [l, tp, card.w, card.h]} />;
          })}
        </>
      ) : null}
      {cap ? (
        <div style={{ position: "absolute", top: 1500, width: "100%", textAlign: "center", fontFamily, fontWeight: 800,
          fontSize: 58, color: "white", padding: "0 90px", ...stroke }}>{cap.text}</div>
      ) : null}
    </AbsoluteFill>
  );
};
