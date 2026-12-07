import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";
import data from "./data.json";

// Transparent overlay for reel 3 ("Your Spotify Wrapped is lying to you"); FFmpeg composites it (synth3_final.py).
// Type follows reference 3 (thin Inter, small lowercase captions) with the Synth pink. Graphics live in the
// ceiling band (y 170-560) above the face (y 590-1290); captions sit under the chin.

const { fontFamily } = loadFont("normal", { weights: ["400", "500", "600"], subsets: ["latin"] });
const PINK = "#FF2E88";
const GREEN = "#1DB954";
const SHADOW = "0 2px 10px rgba(0,0,0,0.55)";
const HIGHLIGHT = /^(spotify|wrapped|lying|concerts|app|artists|synth|bio|live|music|together)/;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

type Caption = { start: number; end: number; text: string };
type P = { t: number; f: number; fps: number };

const sp = (f: number, fps: number, at: number, cfg = { damping: 12, stiffness: 180 }) =>
  spring({ frame: f - Math.round(at * fps), fps, config: cfg });
const fadeOut = (t: number, end: number, d = 0.18) => interpolate(t, [end - d, end], [1, 0], clamp);
const rnd = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

// Spotify-style mark (circle + three arcs) for the "Spotify Wrapped" hook.
const SpotifyMark: React.FC<{ size: number; tint?: string }> = ({ size, tint }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="50" fill={tint ?? GREEN} />
    <g fill="none" stroke="#000" strokeLinecap="round">
      <path d="M22 37 Q50 27 79 41" strokeWidth="9" />
      <path d="M26 53 Q50 45 74 56" strokeWidth="7.5" />
      <path d="M30 67 Q50 61 69 70" strokeWidth="6" />
    </g>
  </svg>
);

const WrappedCard: React.FC<P> = ({ t, f, fps }) => {
  const end = data.missing;
  if (t > end) return null;
  const s = sp(f, fps, 0, { damping: 11, stiffness: 200 });
  const g = t >= data.lying && t < data.lying + 0.38; // glitch window
  const jx = g ? (rnd(f) - 0.5) * 34 : 0;
  const layer = (color: string, dx: number, blend: boolean) => (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center",
      transform: `translateX(${dx}px)`, mixBlendMode: blend ? "screen" : "normal", opacity: blend ? 0.85 : 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        <SpotifyMark size={96} tint={blend ? color : undefined} />
        <div style={{ fontFamily, fontWeight: 500, fontSize: 92, color: blend ? color : "white", letterSpacing: -2, textShadow: blend ? undefined : SHADOW }}>
          Wrapped
        </div>
      </div>
    </div>
  );
  const stamp = sp(f, fps, data.lying, { damping: 9, stiffness: 260 });
  return (
    <div style={{ position: "absolute", top: 290, left: 0, right: 0, height: 300, opacity: fadeOut(t, end),
      transform: `scale(${interpolate(s, [0, 1], [0.7, 1])}) translateY(${interpolate(s, [0, 1], [-40, 0])}px)` }}>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${jx}px)` }}>
        {g && layer("#ff0040", -14, true)}
        {g && layer("#00e5ff", 14, true)}
        {layer("white", 0, false)}
      </div>
      {g && [0, 1, 2].map((k) => (
        <div key={k} style={{ position: "absolute", left: 0, right: 0, top: 10 + rnd(f * 3 + k) * 110, height: 6 + rnd(f + k) * 14,
          background: k % 2 ? "rgba(0,229,255,0.55)" : "rgba(255,0,64,0.55)", transform: `translateX(${(rnd(f + k * 7) - 0.5) * 120}px)` }} />
      ))}
      {t >= data.lying && (
        <div style={{ position: "absolute", top: 140, width: "100%", display: "flex", justifyContent: "center" }}>
          <div style={{ fontFamily, fontWeight: 600, fontSize: 84, color: PINK, border: `6px solid ${PINK}`, borderRadius: 18,
            padding: "2px 30px 8px", transform: `rotate(-7deg) scale(${interpolate(stamp, [0, 1], [2.2, 1])})`,
            opacity: interpolate(stamp, [0, 0.3], [0, 1], clamp), textShadow: SHADOW, background: "rgba(0,0,0,0.25)" }}>
            lying
          </div>
        </div>
      )}
    </div>
  );
};

const ROWS = ["top artist", "minutes listened", "top genre"];
const Stats: React.FC<P> = ({ t, f, fps }) => {
  const a = data.missing - 0.03;
  const end = data.app - 0.05;
  if (t < a || t > end) return null;
  const grow = sp(f, fps, data.concerts, { damping: 14, stiffness: 160 });
  const listOut = interpolate(t, [data.concerts - 0.05, data.concerts + 0.2], [1, 0], clamp);
  const digits = t < data.concerts + 0.2 ? "???" : String(Math.floor(rnd(Math.floor(t * 14)) * 90 + 10)) + "?";
  const missIn = sp(f, fps, data.stat, { damping: 10, stiffness: 220 });
  return (
    <div style={{ position: "absolute", top: 250, left: 130, right: 130, fontFamily, opacity: fadeOut(t, end) }}>
      {ROWS.map((r, i) => {
        const s = sp(f, fps, a + 0.12 + i * 0.22);
        return (
          <div key={r} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 66,
            borderBottom: "1px solid rgba(255,255,255,0.25)", opacity: s * listOut,
            transform: `translateX(${interpolate(s, [0, 1], [-60, 0])}px)`, color: "white", fontSize: 42, textShadow: SHADOW }}>
            <span>{r}</span>
            <span style={{ color: GREEN, fontWeight: 600 }}>✓</span>
          </div>
        );
      })}
      {t >= data.stat && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 90, color: "white",
          fontSize: interpolate(grow, [0, 1], [44, 56]), whiteSpace: "nowrap", textShadow: SHADOW, opacity: missIn,
          transform: `translateY(${interpolate(grow, [0, 1], [0, -120])}px) scale(${interpolate(missIn, [0, 1], [1.3, 1])})` }}>
          <span>concerts you went to</span>
          <span style={{ color: PINK, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{digits}</span>
        </div>
      )}
    </div>
  );
};

const AppIcon: React.FC<P> = ({ t, f, fps }) => {
  const a = data.app;
  const end = data.appStart;
  if (t < a || t > end) return null;
  const s = sp(f, fps, a, { damping: 8, stiffness: 200 });
  const wob = Math.sin((t - a) * 18) * 6 * Math.exp(-(t - a) * 4);
  return (
    <div style={{ position: "absolute", top: 260, width: "100%", display: "flex", justifyContent: "center", opacity: fadeOut(t, end, 0.12) }}>
      <div style={{ width: 150, height: 270, borderRadius: 34, border: `7px solid ${PINK}`, background: "rgba(0,0,0,0.35)",
        transform: `translateY(${interpolate(s, [0, 1], [-260, 0])}px) rotate(${wob}deg)`, display: "flex",
        alignItems: "center", justifyContent: "center", boxShadow: "0 8px 30px rgba(0,0,0,0.5)" }}>
        <span style={{ fontFamily, fontSize: 120, color: "white", fontWeight: 400 }}>?</span>
      </div>
    </div>
  );
};

// Shot B: pink box on the review's "ATTENDED WITH Sam Loiterstein" panel, following the zoompan push (1 + 0.0022/frame).
const Highlight: React.FC<P> = ({ t, f, fps }) => {
  if (t < data.bStart || t >= data.cStart) return null;
  const [bx, by, bw, bh] = data.cards.B;
  const z = 1 + 0.0022 * (t - data.bStart) * fps;
  const map = (x: number, y: number) => [bx + bw / 2 + (x - bw / 2) * z, by + bh / 2 + (y - bh / 2) * z];
  const [hx0, hy0, hx1, hy1] = data.hlB;
  const [x0, y0] = map(hx0, hy0);
  const [x1, y1] = map(hx1, hy1);
  const s = sp(f, fps, data.bStart + 0.12, { damping: 13, stiffness: 220 });
  return (
    <div style={{ position: "absolute", left: x0, top: y0, width: x1 - x0, height: y1 - y0, border: `5px solid ${PINK}`,
      borderRadius: 14, boxShadow: `0 0 24px ${PINK}`, opacity: s, transform: `scale(${interpolate(s, [0, 1], [1.15, 1])})` }} />
  );
};

// Shot C: ripple where the finger taps "I'm Interested".
const Tap: React.FC<{ t: number }> = ({ t }) => {
  const d = t - data.tap + 0.08;
  if (d < 0 || d > 0.6) return null;
  const [cx, cy] = [336, 950];
  const r = interpolate(d, [0, 0.6], [20, 190], { easing: Easing.out(Easing.cubic) });
  return (
    <>
      <div style={{ position: "absolute", left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: "50%",
        border: `6px solid ${PINK}`, opacity: interpolate(d, [0, 0.6], [1, 0]) }} />
      <div style={{ position: "absolute", left: cx - 34, top: cy - 34, width: 68, height: 68, borderRadius: "50%",
        background: "rgba(255,255,255,0.55)", opacity: interpolate(d, [0, 0.25], [1, 0], clamp) }} />
    </>
  );
};

const SynthReveal: React.FC<P> = ({ t, f, fps }) => {
  const a = data.synth;
  const end = data.bio;
  if (t < a || t > end) return null;
  const s = sp(f, fps, a, { damping: 9, stiffness: 210 });
  const w = sp(f, fps, a + 0.12, { damping: 12, stiffness: 200 });
  return (
    <div style={{ position: "absolute", top: 240, width: "100%", display: "flex", flexDirection: "column", alignItems: "center", opacity: fadeOut(t, end) }}>
      <Img src={staticFile("synth3_icon.png")} style={{ width: 210, height: 210, borderRadius: 48,
        boxShadow: `0 10px 40px rgba(255,46,136,0.55)`, transform: `scale(${s}) rotate(${interpolate(s, [0, 1], [-25, 0])}deg)` }} />
      <div style={{ fontFamily, fontWeight: 500, fontSize: 118, color: PINK, letterSpacing: -3, marginTop: 6,
        textShadow: "0 2px 18px rgba(0,0,0,0.7)", opacity: w, transform: `translateY(${interpolate(w, [0, 1], [40, 0])}px)` }}>
        synth
      </div>
    </div>
  );
};

const Flash: React.FC<{ t: number }> = ({ t }) => {
  const d = t - data.synth;
  if (d < 0 || d > 0.22) return null;
  return <AbsoluteFill style={{ background: "white", opacity: interpolate(d, [0, 0.22], [0.4, 0]) }} />;
};

const LinkInBio: React.FC<P> = ({ t, f, fps }) => {
  if (t < data.bio) return null;
  const s = sp(f, fps, data.bio);
  const drop = sp(f, fps, data.search, { damping: 15, stiffness: 170 });
  return (
    <div style={{ position: "absolute", top: interpolate(drop, [0, 1], [360, 560]), width: "100%", display: "flex", justifyContent: "center", fontFamily, transform: `scale(${s})` }}>
      <div style={{ background: PINK, color: "white", borderRadius: 999, padding: "14px 40px", fontSize: 40, fontWeight: 500,
        boxShadow: "0 6px 24px rgba(0,0,0,0.4)" }}>
        Synth · link in bio
      </div>
    </div>
  );
};

const QUERY = "synth live music together";
const StoreSearch: React.FC<P> = ({ t, f, fps }) => {
  if (t < data.search) return null;
  const s = sp(f, fps, data.search, { damping: 14, stiffness: 200 });
  const typed = Math.round(interpolate(t, [data.typeStart, data.together + 0.3], [0, QUERY.length], clamp));
  const caret = Math.floor(t * 2.5) % 2 === 0;
  const res = sp(f, fps, data.together + 0.35, { damping: 13, stiffness: 190 });
  return (
    <div style={{ position: "absolute", top: 240, left: 110, right: 110, fontFamily,
      transform: `translateY(${interpolate(s, [0, 1], [-60, 0])}px)`, opacity: s }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, height: 96, borderRadius: 26, padding: "0 30px",
        background: "rgba(255,255,255,0.94)", boxShadow: "0 8px 30px rgba(0,0,0,0.35)" }}>
        <svg width="40" height="40" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7" stroke="#8e8e93" strokeWidth="2.6" fill="none" /><path d="M15 15l6 6" stroke="#8e8e93" strokeWidth="2.6" strokeLinecap="round" /></svg>
        <span style={{ fontSize: 42, color: typed ? "#111" : "#8e8e93" }}>
          {typed ? QUERY.slice(0, typed) : "App Store"}
          <span style={{ color: "#0a84ff", opacity: caret ? 1 : 0 }}>|</span>
        </span>
      </div>
      {t >= data.together + 0.35 && (
        <div style={{ marginTop: 22, display: "flex", alignItems: "center", gap: 26, padding: "22px 28px", borderRadius: 30,
          background: "rgba(18,18,22,0.88)", boxShadow: "0 8px 30px rgba(0,0,0,0.45)", opacity: res,
          transform: `translateY(${interpolate(res, [0, 1], [40, 0])}px)` }}>
          <Img src={staticFile("synth3_icon.png")} style={{ width: 120, height: 120, borderRadius: 28 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 46, color: "white", fontWeight: 500 }}>Synth</div>
            <div style={{ fontSize: 32, color: "#a1a1aa" }}>Live Music Together</div>
          </div>
          <div style={{ background: PINK, color: "white", fontWeight: 600, fontSize: 36, borderRadius: 999, padding: "12px 34px",
            transform: `scale(${sp(f, fps, data.together + 0.6, { damping: 7, stiffness: 260 })})` }}>GET</div>
        </div>
      )}
    </div>
  );
};

const Captions: React.FC<{ t: number }> = ({ t }) => {
  const c = (data.captions as Caption[]).find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  const inApp = t >= data.appStart && t < data.appEnd;
  return (
    <div style={{ position: "absolute", top: inApp ? 1690 : 1560, width: "100%", textAlign: "center", fontFamily, fontWeight: 400,
      fontSize: 44, color: "white", textShadow: "0 2px 8px rgba(0,0,0,0.75), 0 0 2px rgba(0,0,0,0.6)", padding: "0 110px",
      WebkitTextStroke: "7px rgba(0,0,0,0.6)", paintOrder: "stroke fill" }}>
      {c.text.split(" ").map((w, i) => (
        <span key={i} style={{ color: HIGHLIGHT.test(w) ? PINK : "white" }}>{w} </span>
      ))}
    </div>
  );
};

export const LyingVideo: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const p = { t, f, fps };
  return (
    <AbsoluteFill>
      <WrappedCard {...p} />
      <Stats {...p} />
      <AppIcon {...p} />
      <Highlight {...p} />
      <Tap t={t} />
      <SynthReveal {...p} />
      <StoreSearch {...p} />
      <LinkInBio {...p} />
      <Captions t={t} />
      <Flash t={t} />
    </AbsoluteFill>
  );
};
