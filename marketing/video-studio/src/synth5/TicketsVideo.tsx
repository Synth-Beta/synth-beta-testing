import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

// Transparent overlay for reel 5 (why are concert tickets so expensive?). Every graphic is keyed to a spoken word
// (beats in data.json from synth5_build.py) and sits in the chest band, under the face. FFmpeg composites it.

const { fontFamily } = loadFont("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });
const PINK = "#FF2E88";
const RED = "#E8262E";
const GREEN = "#1DB954";
const HIGHLIGHT = /^(synth|concert|ticket|fee|bots|price|double|cheap|half|worth|\$)/;

type Caption = { start: number; end: number; text: string };
type Beats = Record<string, number>;
export type TicketsData = { duration: number; captions: Caption[]; beats: Beats };

const useT = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return { f, fps, t: f / fps };
};
const pop = (f: number, fps: number, at: number, damping = 11) =>
  spring({ frame: f - Math.round(at * fps), fps, config: { damping, stiffness: 220 } });
const fade = (t: number, a: number, b: number) =>
  interpolate(t, [a, a + 0.12, b - 0.15, b], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
const card: React.CSSProperties = { background: "white", color: "black", borderRadius: 26, fontFamily,
  boxShadow: "0 10px 36px rgba(0,0,0,0.35)" };

const Captions: React.FC<{ captions: Caption[] }> = ({ captions }) => {
  const { t } = useT();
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

const Title: React.FC<{ text: string }> = ({ text }) => {
  const { f, fps } = useT();
  const s = spring({ frame: f, fps, config: { damping: 14, stiffness: 180 } });
  return (
    <div style={{ position: "absolute", top: 300, width: "100%", display: "flex", justifyContent: "center",
      transform: `scale(${interpolate(s, [0, 1], [0.85, 1])})`, opacity: s }}>
      <div style={{ ...card, fontWeight: 600, fontSize: 52, lineHeight: 1.2, padding: "14px 30px", borderRadius: 16,
        maxWidth: 820, textAlign: "center" }}>{text}</div>
    </div>
  );
};

// Every graphic is ONE pill at the same spot as "½ the price" (chest, under the chin): the face stays clear and the
// pill swaps on each spoken beat, so the viewer sees him talk while the graphic says the same thing.
const SPOT = 1240;
const Pill: React.FC<{ at: number; from: number; to: number; bg?: string; color?: string; children: React.ReactNode;
  rotate?: number; big?: boolean }> = ({ at, from, to, bg = "white", color = "black", children, rotate = 0, big }) => {
  const { f, fps, t } = useT();
  const s = pop(f, fps, at, big ? 8 : 11);
  return (
    <div style={{ position: "absolute", top: SPOT, width: "100%", display: "flex", justifyContent: "center", opacity: fade(t, from, to) }}>
      <div style={{ background: bg, color, fontFamily, fontWeight: 800, fontSize: 52, padding: "12px 34px", borderRadius: 999,
        display: "flex", alignItems: "center", gap: 16, boxShadow: "0 8px 28px rgba(0,0,0,0.3)",
        transform: `rotate(${rotate}deg) scale(${big ? interpolate(s, [0, 1], [2, 1]) : s})` }}>{children}</div>
    </div>
  );
};

// pick the step whose beat has passed; each step shows until the next one
const Steps: React.FC<{ steps: { at: number; el: (from: number, to: number) => React.ReactNode }[]; end: number }> = ({ steps, end }) => {
  const { t } = useT();
  const i = steps.filter((x) => t >= x.at).length - 1;
  if (i < 0 || t >= end) return null;
  const to = i + 1 < steps.length ? steps[i + 1].at + 0.15 : end;
  return <>{steps[i].el(i ? steps[i].at - 1 : steps[i].at, to)}</>;
};

// "fee on fee on fee": one red pill drops onto the pile per spoken "fee", each tilted, the pile shakes on the last
const FeePile: React.FC<{ b: Beats; from: number; to: number }> = ({ b, from, to }) => {
  const { f, fps, t } = useT();
  const drops: [number, number, number][] = [[b.f5, -4, -30], [b.f5b, 5, 25], [b.f5c, -8, -10]];
  const shake = t >= b.f5c && t < b.f5c + 0.3 ? Math.sin(f * 2.3) * 8 : 0;
  return (
    <div style={{ position: "absolute", top: SPOT, width: "100%", height: 260, opacity: fade(t, from, to),
      transform: `translateX(${shake}px)` }}>
      {drops.filter(([at]) => t >= at).map(([at, rot, dx], i) => {
        const s = pop(f, fps, at, 9);
        return (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: i * 62, display: "flex", justifyContent: "center",
            transform: `translate(${dx}px, ${interpolate(s, [0, 1], [-120, 0])}px) rotate(${rot}deg)`, opacity: Math.min(1, s * 2) }}>
            <div style={{ background: RED, color: "white", fontFamily, fontWeight: 800, fontSize: 52 + i * 8, padding: "10px 34px",
              borderRadius: 999, boxShadow: "0 8px 24px rgba(0,0,0,0.35)", border: "3px solid white" }}>+ fee</div>
          </div>
        );
      })}
    </div>
  );
};

const Bar: React.FC<{ b: Beats }> = ({ b }) => {
  const { t } = useT();
  const fill = interpolate(t, [b.wait, b.boom], [0.05, 0.97], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ width: 160, height: 16, background: "#eee", borderRadius: 8, overflow: "hidden" }}>
      <div style={{ width: `${fill * 100}%`, height: "100%", background: PINK }} />
    </div>
  );
};

const Graphics: React.FC<{ b: Beats; duration: number }> = ({ b, duration }) => {
  const price = (at: number, v: string, c: string) =>
    ({ at, el: (fr: number, to: number) => <Pill at={at} from={fr} to={to} color={c}>{v} <span style={{ color: RED }}>↑</span></Pill> });
  const fee = (at: number, v: string) =>
    ({ at, el: (fr: number, to: number) => <Pill at={at} from={fr} to={to} bg={RED} color="white">+ {v}</Pill> });
  const icon = <Img src={staticFile("synth3_icon.png")} style={{ width: 64, height: 64, borderRadius: 16, margin: "-4px 0 -4px -18px" }} />;
  return (
    <>
      <Steps end={b.bots} steps={[
        { at: b.pricing, el: (fr, to) => <Pill at={b.pricing} from={fr} to={to} bg={PINK} color="white">dynamic pricing</Pill> },
        price(b.p89, "$89", "black"), price(b.p149, "$149", RED), price(b.p200, "$200", RED),
        { at: b.fees, el: (fr, to) => <Pill at={b.fees} from={fr} to={to}>$200 <span style={{ color: RED }}>+ fees</span></Pill> },
        fee(b.f1, "facility fee"), fee(b.f2, "venue fee"), fee(b.f3, "ticket fee"), fee(b.f4, "service fee"),
        { at: b.f5, el: (fr, to) => <FeePile b={b} from={fr} to={to} /> },
      ]} />
      <Steps end={b.whatif} steps={[
        { at: b.bots, el: (fr, to) => <Pill at={b.bots} from={fr} to={to}>pre-sale queue <Bar b={b} /></Pill> },
        { at: b.boom, el: (fr, to) => <Pill at={b.boom} from={fr} to={to} bg="rgba(255,255,255,0.95)" color={RED} rotate={-7} big>
            <span style={{ fontSize: 76, letterSpacing: 2 }}>SOLD OUT</span></Pill> },
        { at: b.double, el: (fr, to) => <Pill at={b.double} from={fr} to={to} bg={RED} color="white">resale: 2x the price</Pill> },
      ]} />
      <Steps end={b.synth} steps={[
        { at: b.half, el: (fr, to) => <Pill at={b.half} from={fr} to={to} bg={GREEN} color="white">½ the price</Pill> },
      ]} />
      <Steps end={duration + 1} steps={[
        { at: b.synth, el: (fr, to) => <Pill at={b.synth} from={fr} to={to}>{icon} synth</Pill> },
        { at: b.worth, el: (fr, to) => <Pill at={b.worth} from={fr} to={to} bg={PINK} color="white">{icon} worth it? ✓</Pill> },
      ]} />
    </>
  );
};

// "what if": a quick white flash resets the screen
const Flash: React.FC<{ at: number }> = ({ at }) => {
  const { t } = useT();
  const o = interpolate(t, [at, at + 0.05, at + 0.25], [0, 0.55, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return o > 0 ? <AbsoluteFill style={{ background: "white", opacity: o }} /> : null;
};

export const TicketsVideo: React.FC<{ data: TicketsData; title: string }> = ({ data, title }) => (
  <AbsoluteFill>
    <Title text={title} />
    <Graphics b={data.beats} duration={data.duration} />
    <Flash at={data.beats.whatif} />
    <Captions captions={data.captions} />
  </AbsoluteFill>
);
