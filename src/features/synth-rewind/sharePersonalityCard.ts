import { personalities, type Personality } from './rewindData';

const W = 1080;
const H = 1920;
const PINK = '#CC2486';
const INK = '#0E0E0E';
const WHITE = '#FFFFFF';
const LOGO = 'https://getsynth.app/Logos/Main%20logo%20black%20background.png';

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('logo'));
      img.src = src;
    });
    return img;
  } catch {
    return null;
  }
}

/** Branded 1080×1920 personality card (pink/black). No private stats or identity. */
export async function renderPersonalityShareCard(type: Personality): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const p = personalities[type];
  ctx.fillStyle = PINK;
  ctx.fillRect(0, 0, W, H * 0.42);
  ctx.fillStyle = INK;
  ctx.fillRect(0, H * 0.42, W, H * 0.58);

  const logo = await loadImage(LOGO);
  if (logo) ctx.drawImage(logo, 72, 72, 96, 96);

  ctx.fillStyle = WHITE;
  ctx.font = '700 28px Inter, Arial, sans-serif';
  ctx.fillText('SYNTH REWIND 2026', 196, 130);

  ctx.font = '800 42px Inter, Arial, sans-serif';
  ctx.fillText('2027 concert personality', 72, 280);

  ctx.font = '900 96px Inter, Arial, sans-serif';
  const nameLines = wrapText(ctx, p.name, W - 144);
  let y = 420;
  for (const line of nameLines) {
    ctx.fillText(line, 72, y);
    y += 110;
  }

  ctx.fillStyle = WHITE;
  ctx.font = '700 44px Inter, Arial, sans-serif';
  y = H * 0.42 + 160;
  for (const line of wrapText(ctx, p.tagline, W - 144)) {
    ctx.fillText(line, 72, y);
    y += 64;
  }

  ctx.font = '500 34px Inter, Arial, sans-serif';
  ctx.fillStyle = '#dedede';
  y += 24;
  for (const line of wrapText(ctx, p.description, W - 144)) {
    ctx.fillText(line, 72, y);
    y += 48;
  }

  ctx.fillStyle = PINK;
  ctx.font = '800 36px Inter, Arial, sans-serif';
  ctx.fillText('getsynth.app', 72, H - 96);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not export share card');
  return blob;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) current = next;
    else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function sharePersonalityCard(type: Personality): Promise<void> {
  const p = personalities[type];
  const text = `My 2027 concert personality: ${p.name} — ${p.tagline} | Synth Rewind 2026`;
  const url = 'https://getsynth.app';
  const blob = await renderPersonalityShareCard(type);
  const file = new File([blob], 'synth-rewind-2026-personality.png', { type: 'image/png' });

  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title: 'Synth Rewind 2026', text, url, files: [file] });
    return;
  }
  if (navigator.share) {
    await navigator.share({ title: 'Synth Rewind 2026', text: `${text} ${url}` });
    return;
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return;
  }
  throw new Error('Sharing is unavailable on this device.');
}
