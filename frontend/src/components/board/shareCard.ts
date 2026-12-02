import toast from 'react-hot-toast';

/** Imagen para el grupo de WhatsApp: el resultado de una partida o el resumen de una noche. */
export interface ResultCard {
  /** Liga o juego, arriba y pequeño. */
  title: string;
  /** Qué se comparte: la partida o la noche. */
  subtitle: string;
  /** Quién ha ganado, en grande. */
  headline: string;
  rows: { rank: number; name: string; value: string }[];
}

const WIDTH = 1080;
const ROW = 104;
const PAPER = '#f3ecdc';
const INK = '#111827';
const GOLD = '#f0c94c';
const INKS = ['#113a46', '#7a1f5c', '#8a3b12', '#5c4a12', '#1f3a7a'];
const DISPLAY = "'Anton', 'Arial Narrow', sans-serif";
const TEXT = "'Inter', system-ui, sans-serif";

const initials = (name: string) => name.trim().slice(0, 2);

/** Tarjeta con el aspecto de la app: titular en Anton y una cara a rotulador por fila. */
function draw(card: ResultCard): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = 400 + card.rows.length * ROW;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede crear la imagen');
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, WIDTH - 40, canvas.height - 40);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `400 44px ${DISPLAY}`;
  ctx.fillText(card.title.toUpperCase(), 72, 110, WIDTH - 144);
  ctx.font = `500 30px ${TEXT}`;
  ctx.fillText(card.subtitle, 72, 160, WIDTH - 144);
  ctx.font = `400 84px ${DISPLAY}`;
  ctx.fillText(card.headline.toUpperCase(), 72, 270, WIDTH - 144);
  card.rows.forEach((row, index) => {
    const y = 330 + index * ROW;
    if (row.rank === 1) {
      ctx.fillStyle = GOLD;
      ctx.fillRect(48, y, WIDTH - 96, ROW - 12);
    }
    const middle = y + (ROW - 12) / 2;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = `400 44px ${DISPLAY}`;
    ctx.fillText(`${row.rank}.º`, 72, middle);
    ctx.fillStyle = INKS[index % INKS.length];
    ctx.beginPath();
    ctx.arc(210, middle, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.textAlign = 'center';
    ctx.font = `400 34px ${DISPLAY}`;
    ctx.fillText(initials(row.name), 210, middle + 2);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.font = `700 40px ${TEXT}`;
    ctx.fillText(row.name, 270, middle, 420);
    ctx.textAlign = 'right';
    ctx.font = `600 34px ${TEXT}`;
    ctx.fillText(row.value, WIDTH - 72, middle, 330);
    ctx.textAlign = 'left';
  });
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `400 30px ${DISPLAY}`;
  ctx.fillText('PORRAPP', 72, canvas.height - 52);
  return canvas;
}

/** Comparte la tarjeta como imagen; si el navegador no comparte archivos, la descarga. */
export async function shareResult(card: ResultCard): Promise<void> {
  try {
    const canvas = draw(card);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo generar la imagen');
    const fileName = `${card.subtitle.replace(/[^\p{L}\p{N}]+/gu, '_')}.png`;
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `${card.title}: ${card.headline}` });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = fileName;
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('Imagen descargada: ya puedes mandarla al grupo');
  } catch {
    toast.error('No se pudo crear la imagen del resultado');
  }
}
