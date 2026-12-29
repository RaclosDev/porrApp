import type { LeaderboardRow } from '../../hooks/useLeaderboard';
import { pointsUnit } from '../../utils/points';
import { sizedPhoto } from '../../utils/sizedPhoto';
import { avatarInk, avatarLetters } from '../Avatar';
import { TIE_FACES, podiumPlaces, tieNames } from '../MatchdayPodium';
import { isOwnRow } from './leaderboardColumns';

interface RankingImage {
  /** Filas que cuentan, ya ordenadas. */
  rows: LeaderboardRow[];
  competitionName: string | null;
  leagueName: string;
  userId: string | number | null | undefined;
  userName: string | null | undefined;
}

const WIDTH = 800;
const PAD = 30;
const TOP = 137;
const ROW = 44;
const ROW_GAP = 8;
const COLUMN = 360;
/** Safari no crea lienzos de más de 16 millones de píxeles. */
const MAX_PIXELS = 16_000_000;
const DISPLAY = "'Anton', 'Arial Narrow', sans-serif";
const TEXT = "'Inter', sans-serif";
/** Tinta y fondo de las letras de un avatar sobre un cromo claro (`.sticker .user-avatar-ink`). */
const INKS = [
  ['#111827', '#d6eaec'],
  ['#a3177f', '#f3dbec'],
  ['#a8470b', '#f6e1cf'],
  ['#6b5200', '#efe5c2'],
  ['#1d4ed8', '#dbe4f8'],
];

/** La foto, o null si no hay o no se puede usar: entonces salen las letras. */
async function photo(url: string): Promise<HTMLImageElement | null> {
  const src = sizedPhoto(url, 64);
  if (!src) return null;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = src;
  return image.decode().then(
    () => image,
    () => null,
  );
}

/** Imagen de la clasificación para compartir: podio con cromos y el resto en dos columnas. */
export async function drawRanking({
  rows,
  competitionName,
  leagueName,
  userId,
  userName,
}: RankingImage): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede crear la imagen');
  await Promise.all(
    [`20px ${DISPLAY}`, `700 20px ${TEXT}`, `20px ${TEXT}`].map((font) =>
      document.fonts?.load(font),
    ),
  );

  const places = podiumPlaces(rows);
  const rest = rows.filter((row) => !places.some(({ leaders }) => leaders.includes(row)));
  const faces = new Map(
    await Promise.all(
      places
        .flatMap(({ leaders }) => leaders.slice(0, TIE_FACES))
        .map(async (row) => [row.key, await photo(row.avatarUrl)] as const),
    ),
  );

  /** Reparte el texto en líneas que caben en `width`. */
  const wrap = (text: string, font: string, width: number) => {
    ctx.font = font;
    // Una palabra más ancha que la tarjeta se parte.
    const words = text.split(' ').flatMap((word) => {
      const parts = [''];
      for (const letter of word) {
        const last = parts[parts.length - 1];
        if (last && ctx.measureText(last + letter).width > width) parts.push(letter);
        else parts[parts.length - 1] = last + letter;
      }
      return parts;
    });
    return words.reduce<string[]>((lines, word) => {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (!lines.length || ctx.measureText(longer).width > width) lines.push(word);
      else lines[lines.length - 1] = longer;
      return lines;
    }, []);
  };
  const cards = places.map(({ score, leaders }, index) => {
    const first = index === 0;
    const width = first ? 220 : 180;
    const nameFont = `${first ? 18 : 16}px ${DISPLAY}`;
    const face = first ? 64 : 44;
    const tied = leaders.length > 1;
    const name = wrap((tied ? 'Empate' : leaders[0].name).toUpperCase(), nameFont, width - 34);
    const members = tied
      ? wrap(tieNames(leaders.map((row) => row.name)), `11px ${TEXT}`, width - 34)
      : [];
    const height = Math.max(
      first ? 220 : 200,
      (first ? 33 : 27) + face + 16 + name.length * 22 + 44 + members.length * 14 + 14,
    );
    return { score, leaders, first, width, nameFont, face, name, members, height, index };
  });
  // El primero sobresale por arriba; los otros dos se apoyan más abajo.
  const base = TOP + Math.max(0, ...cards.map((card) => card.height + (card.first ? 16 : 0)));
  const listTop = cards.length ? base + 40 : TOP;
  const half = Math.ceil(rest.length / 2);
  const height = rest.length
    ? listTop + half * (ROW + ROW_GAP) - ROW_GAP + PAD
    : base + (cards.length ? 50 : 0);

  const scale = Math.min(2, Math.sqrt(MAX_PIXELS / (WIDTH * height)));
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);

  const theme = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) => theme.getPropertyValue(name).trim() || fallback;
  const main = color('--text-main', '#f4f4f5');
  const muted = color('--text-muted', '#a1a1aa');
  const write = (text: string, x: number, y: number, font: string, ink: string) => {
    ctx.font = font;
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, line = '', size = 1) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fillStyle = fill;
    ctx.fill();
    if (!line) return;
    ctx.lineWidth = size;
    ctx.strokeStyle = line;
    ctx.stroke();
  };
  const drawFace = (row: LeaderboardRow, x: number, y: number, size: number) => {
    const image = faces.get(row.key);
    const [ink, fill] = INKS[avatarInk(row.userId, row.name)];
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.clip();
    if (image) {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const left = (image.naturalWidth - side) / 2;
      const top = (image.naturalHeight - side) / 2;
      ctx.drawImage(image, left, top, side, side, x - size / 2, y - size / 2, size, size);
    } else {
      const letters = avatarLetters(row.name);
      write(letters, x, y + 1, `${size * (letters.length > 1 ? 0.4 : 0.52)}px ${DISPLAY}`, ink);
    }
    ctx.restore();
  };

  ctx.fillStyle = color('--surface', '#17191d');
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = (competitionName ? `Porra ${competitionName}` : 'PorrApp').toUpperCase();
  const titleFont = `28px ${DISPLAY}`;
  ctx.font = titleFont;
  ctx.fillStyle = main;
  ctx.fillText(title, WIDTH / 2, 63, WIDTH - 2 * PAD);
  ctx.font = `700 18px ${TEXT}`;
  ctx.fillStyle = muted;
  ctx.fillText(`Clasificación: ${leagueName}`, WIDTH / 2, 100, WIDTH - 2 * PAD);
  ctx.fillStyle = main;
  ctx.fillRect(PAD, 115, WIDTH - 2 * PAD, 2);

  // En pantalla, el segundo a la izquierda, el primero en medio y el tercero a la derecha.
  const across = [cards[1], cards[0], cards[2]].filter(Boolean);
  let left = (WIDTH - across.reduce((sum, card) => sum + card.width + 4, -4)) / 2;
  for (const card of across) {
    const { leaders, first, width, face } = card;
    const top = base - card.height - (first ? 16 : 0);
    const x = left + width / 2;
    left += width + 4;
    if (first)
      box(x - width / 2 + 2.5, top + 2.5, width - 5, card.height - 5, '#ffffff', '#fbbf24', 5);
    else box(x - width / 2, top, width, card.height, '#ffffff');
    write(`${card.index + 1}.º`, x - width / 2 + 25, top + 30, `18px ${DISPLAY}`, '#4b5563');
    let y = top + (first ? 33 : 27) + face / 2;
    // Como en pantalla: si no caben todos, la última cara es un «+N».
    const more = leaders.length > TIE_FACES ? leaders.length - TIE_FACES + 1 : 0;
    const count = Math.min(leaders.length, TIE_FACES);
    const faceX = (index: number) => x + (index - (count - 1) / 2) * face * 0.7;
    leaders
      .slice(0, more ? count - 1 : count)
      .forEach((row, index) => drawFace(row, faceX(index), y, face));
    if (more) {
      ctx.beginPath();
      ctx.arc(faceX(count - 1), y, face / 2, 0, Math.PI * 2);
      ctx.fillStyle = '#e5e7eb';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      write(`+${more}`, faceX(count - 1), y + 1, `700 ${face * 0.32}px ${TEXT}`, '#111827');
    }
    y += face / 2 + 27;
    for (const line of card.name) {
      write(line, x, y, card.nameFont, '#111827');
      y += 22;
    }
    y += 13;
    const points = `${card.score.toLocaleString('es-ES')} ${pointsUnit(card.score)}`;
    write(points, x, y, `${first ? 26 : 20}px ${DISPLAY}`, '#111827');
    y += 30;
    for (const line of card.members) {
      write(line, x, y, `11px ${TEXT}`, '#111827');
      y += 14;
    }
  }

  rest.forEach((row, index) => {
    const x = index < half ? PAD : WIDTH - PAD - COLUMN;
    const y = listTop + (index % half) * (ROW + ROW_GAP);
    const own = isOwnRow(row, userId, userName);
    const line = own ? color('--accent', '#3b82f6') : color('--border', 'rgb(128 128 128 / 0.25)');
    box(x + 0.5, y + 0.5, COLUMN - 1, ROW - 1, color('--surface-raised', '#202328'), line);
    const middle = y + ROW / 2 + 1;
    ctx.textAlign = 'center';
    write(String(row.rank ?? '-'), x + 27, middle, `800 14px ${TEXT}`, muted);
    ctx.textAlign = 'right';
    const total = `${row.points.total} ${pointsUnit(row.points.total)}`;
    write(total, x + COLUMN - 13, middle, `700 20px ${TEXT}`, main);
    const room = COLUMN - 13 - ctx.measureText(total).width - 12 - 53;
    ctx.textAlign = 'left';
    ctx.font = `700 18px ${TEXT}`;
    let name = row.name;
    // Un nombre largo se corta con «…» en vez de partir la fila en dos.
    while (ctx.measureText(name).width > room && name.length > 1)
      name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    write(name, x + 53, middle, `700 18px ${TEXT}`, main);
  });
  return canvas;
}
