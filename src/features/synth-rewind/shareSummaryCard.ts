import type { Slide } from './engine/rewind.ts';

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
      img.onerror = () => reject(new Error('img'));
      img.src = src;
    });
    return img;
  } catch {
    return null;
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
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

/** 1080×1920 summary share card — no private quotes, contacts, or home location. */
export async function renderRewindSummaryCard(summary: Slide, year = 2026): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = PINK;
  ctx.fillRect(0, 0, W, H * 0.38);
  ctx.fillStyle = INK;
  ctx.fillRect(0, H * 0.38, W, H * 0.62);

  const logo = await loadImage(LOGO);
  if (logo) ctx.drawImage(logo, 72, 72, 96, 96);

  ctx.fillStyle = WHITE;
  ctx.font = '800 28px Inter, Arial, sans-serif';
  ctx.fillText(`SYNTH REWIND ${year}`, 196, 132);

  ctx.font = '900 72px Inter, Arial, sans-serif';
  let y = 320;
  for (const line of wrap(ctx, summary.headline || `My ${year} Rewind`, W - 144)) {
    ctx.fillText(line, 72, y);
    y += 84;
  }

  ctx.fillStyle = WHITE;
  ctx.font = '600 34px Inter, Arial, sans-serif';
  y = H * 0.38 + 120;
  for (const line of wrap(ctx, summary.body || 'Your year. Your soundtrack.', W - 144)) {
    ctx.fillText(line, 72, y);
    y += 48;
  }

  y += 36;
  for (const stat of (summary.stats ?? []).slice(0, 6)) {
    ctx.fillStyle = '#dedede';
    ctx.font = '600 28px Inter, Arial, sans-serif';
    ctx.fillText(String(stat.label), 72, y);
    ctx.fillStyle = PINK;
    ctx.font = '800 32px Inter, Arial, sans-serif';
    const value = String(stat.value);
    const width = ctx.measureText(value).width;
    ctx.fillText(value, W - 72 - width, y);
    y += 64;
  }

  ctx.fillStyle = PINK;
  ctx.font = '800 36px Inter, Arial, sans-serif';
  ctx.fillText('getsynth.app', 72, H - 96);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not export summary card');
  return blob;
}

export async function shareRewindSummary(summary: Slide, year = 2026): Promise<void> {
  const text = `My ${year} Synth Rewind: ${summary.headline} | getsynth.app`;
  const blob = await renderRewindSummaryCard(summary, year);
  const file = new File([blob], `synth-rewind-${year}.png`, { type: 'image/png' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title: `Synth Rewind ${year}`, text, url: 'https://getsynth.app', files: [file] });
    return;
  }
  if (navigator.share) {
    await navigator.share({ title: `Synth Rewind ${year}`, text });
    return;
  }
  // Download fallback
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
  if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(`${text} https://getsynth.app`);
}
