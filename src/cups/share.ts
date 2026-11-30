// A cup as a picture (round 10: the app's dark card, the cup's trophy art and gold), drawn on a
// canvas and handed to the share sheet (Android) or downloaded (browser).
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { trophySvg } from '../components/CupTrophy';
import type { Chronicle } from './story';

const FONT = 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(' ');
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > max && line) {
      out.push(line);
      line = w;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

/** Draw the cup card (1080 px wide) and return it as a PNG data URL. */
export async function chronicleImage(ch: Chronicle, tier: string, won: boolean): Promise<string> {
  const W = 1080;
  const pad = 80;
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = `400 36px ${FONT}`;
  const body = ch.lines.flatMap((l) => [...wrap(g, l, W - pad * 2), '']);
  const H = 560 + body.length * 48 + 220;
  c.width = W;
  c.height = H;
  // The app's dark surface with a soft gold light from the top.
  g.fillStyle = '#1c1a17';
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, 140, 20, W / 2, 140, 620);
  glow.addColorStop(0, 'rgba(242,181,28,0.28)');
  glow.addColorStop(1, 'rgba(242,181,28,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(242,181,28,0.55)';
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(28, 28, W - 56, H - 56, 36);
  g.stroke();
  const art = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(trophySvg(tier, won))}`);
  if (art) g.drawImage(art, W / 2 - 110, 70, 220, 248);
  g.textAlign = 'center';
  g.fillStyle = '#e3b341';
  g.font = `800 28px ${FONT}`;
  g.fillText('CHESS COACH · CUPS', W / 2, 372);
  g.fillStyle = '#ffffff';
  g.font = `800 60px ${FONT}`;
  g.fillText(ch.title, W / 2, 446);
  g.fillStyle = '#a8a29e';
  g.font = `500 32px ${FONT}`;
  g.fillText(ch.subtitle, W / 2, 496);
  g.textAlign = 'left';
  g.fillStyle = '#e7e5e4';
  g.font = `400 36px ${FONT}`;
  let y = 590;
  for (const l of body) {
    g.fillText(l, pad, y);
    y += 48;
  }
  const cols = ch.stats.length;
  const cw = (W - pad * 2) / cols;
  ch.stats.forEach((s, i) => {
    const x = pad + i * cw + cw / 2;
    g.textAlign = 'center';
    g.fillStyle = '#f2b51c';
    g.font = `800 50px ${FONT}`;
    g.fillText(s.value, x, y + 70);
    g.fillStyle = '#a8a29e';
    g.font = `700 24px ${FONT}`;
    g.fillText(s.label.toUpperCase(), x, y + 110);
  });
  return c.toDataURL('image/png');
}

export async function shareChronicle(ch: Chronicle, tier: string, won = false): Promise<void> {
  const url = await chronicleImage(ch, tier, won);
  const name = `cup-${Date.now()}.png`;
  if (Capacitor.isNativePlatform()) {
    const res = await Filesystem.writeFile({ path: name, data: url.split(',')[1], directory: Directory.Cache });
    await Share.share({ title: ch.title, text: ch.title, url: res.uri, dialogTitle: ch.title });
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  }
}
