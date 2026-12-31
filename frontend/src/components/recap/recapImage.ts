import type { YearRecapCard } from '../../types/api';
import { canvasToPngBlob } from '../../utils/shareImage';
import { avatarLetters } from '../Avatar';

const WIDTH = 1080;
const HEIGHT = 1920;
const LEFT = 90;
const RIGHT = WIDTH - LEFT;
const INK = '#111827';
const PAPER = '#f3ecdc';
const GOLD = '#e5b93c';
const DISPLAY = "'Anton', 'Arial Narrow', sans-serif";
const TEXT = "'Inter Variable', 'Inter', system-ui, sans-serif";

function loadPhoto(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** Parte un titular en líneas que caben a lo ancho. */
function lines(ctx: CanvasRenderingContext2D, text: string): string[] {
  const result: string[] = [];
  for (const word of text.split(' ')) {
    const last = result[result.length - 1];
    if (last && ctx.measureText(`${last} ${word}`).width <= RIGHT - LEFT) {
      result[result.length - 1] = `${last} ${word}`;
    } else {
      result.push(word);
    }
  }
  return result;
}

/** La última tarjeta como imagen vertical, para el grupo o para una historia. */
export async function recapImage(
  card: YearRecapCard,
  person: { name: string; avatarUrl: string | null },
): Promise<Blob> {
  const [photo] = await Promise.all([
    loadPhoto(person.avatarUrl),
    document.fonts?.load(`400 150px 'Anton'`),
    document.fonts?.load(`700 46px 'Inter Variable'`),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede crear la imagen');
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const radius = 190;
  const centerY = 230 + radius;
  ctx.save();
  ctx.beginPath();
  ctx.arc(LEFT + radius, centerY, radius, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
  if (photo) {
    ctx.beginPath();
    ctx.arc(LEFT + radius, centerY, radius - 12, 0, Math.PI * 2);
    ctx.clip();
    const side = Math.min(photo.naturalWidth, photo.naturalHeight);
    ctx.drawImage(
      photo,
      (photo.naturalWidth - side) / 2,
      (photo.naturalHeight - side) / 2,
      side,
      side,
      LEFT,
      centerY - radius,
      radius * 2,
      radius * 2,
    );
  } else {
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 170px ${DISPLAY}`;
    ctx.fillText(avatarLetters(person.name), LEFT + radius, centerY + 8);
  }
  ctx.restore();

  ctx.fillStyle = PAPER;
  ctx.font = `700 50px ${TEXT}`;
  ctx.fillText(card.kicker ?? '', LEFT, 750, RIGHT - LEFT);
  ctx.fillStyle = GOLD;
  ctx.font = `400 165px ${DISPLAY}`;
  let y = 750;
  for (const line of lines(ctx, (card.title ?? '').toUpperCase())) {
    y += 200;
    ctx.fillText(line, LEFT, y, RIGHT - LEFT);
  }

  y += 90;
  for (const row of card.rows ?? []) {
    ctx.fillStyle = 'rgb(243 236 220 / 25%)';
    ctx.fillRect(LEFT, y, RIGHT - LEFT, 3);
    ctx.fillStyle = PAPER;
    ctx.font = `700 46px ${TEXT}`;
    ctx.fillText(row.label, LEFT, y + 88, 480);
    ctx.textAlign = 'right';
    ctx.font = `400 68px ${DISPLAY}`;
    ctx.fillText(row.value.toUpperCase(), RIGHT, y + 95, 420);
    ctx.textAlign = 'left';
    y += 140;
  }

  ctx.fillStyle = PAPER;
  ctx.font = `400 54px ${DISPLAY}`;
  ctx.fillText('PORRAPP', LEFT, HEIGHT - 110);
  ctx.textAlign = 'right';
  ctx.font = `700 38px ${TEXT}`;
  ctx.fillText('porrapp.app', RIGHT, HEIGHT - 112);
  return canvasToPngBlob(canvas);
}
