import { useEffect, useRef, useState } from 'react';
import {
  fetchRows,
  snapshotRows,
  wallKeys,
  type WallCard,
  type WallKey,
  type WallRow,
} from './matchWallData';

/**
 * Muro de partidos: una fila por competición (en la portada, LaLiga, Premier, UFC y Champions; en una
 * página de contenido, la suya arriba) con los partidos de su ronda en juego, que pasan despacio detrás del titular. Es decorativo (aria-hidden) y solo CSS.
 * Sale con una foto guardada y, ya en el navegador, se cambia por los partidos del momento. Los escudos
 * van como fondo y no como <img>: esta primera pantalla se prerenderiza oculta en todas las páginas
 * (seo/landingShell.tsx) y un fondo de un elemento oculto no se descarga.
 * Cada fila lleva cientos de tarjetas fuera de pantalla: el escudo solo se pide cuando su tarjeta está a
 * punto de entrar (ver `REACH_MARGIN_X`), no todos de golpe.
 */

/** Segundos que tarda en pasar cada tarjeta: la velocidad no depende de cuántos partidos tenga la ronda. */
const SECONDS_PER_CARD = [20, 16, 23, 14, 18];
/**
 * Píxeles por fuera de la pantalla desde los que una tarjeta ya pide su escudo: algo más de una tarjeta,
 * que a la velocidad del muro (11-19 px/s) son más de 15 s de margen.
 */
const REACH_MARGIN_X = 240;
/** Lo mismo en vertical: un muro bajo el pliegue no pide nada hasta que se acerca. */
const REACH_MARGIN_Y = 300;
/** Cada cuánto se mira qué tarjetas han llegado (ms), además de al cambiar de tamaño o desplazarse. */
const REACH_EVERY_MS = 1000;
/** Tarjetas mínimas por vuelta, para que la fila cubra pantallas anchas sin hueco antes de repetirse. */
const MIN_CARDS_PER_LOOP = 8;

/** Rango de tarjetas de una fila que ya han estado cerca de la pantalla (primera y última, ambas incluidas). */
type Reach = readonly [number, number] | null;

function Side({ side, fight, near }: { side: WallCard['home']; fight: boolean; near: boolean }) {
  return (
    <div className="match-card__team">
      <span
        className={`match-card__crest${fight ? ' match-card__crest--face' : ''}`}
        style={near && side.logo ? { backgroundImage: `url(${side.logo})` } : undefined}
      />
      <span className="match-card__name" data-t={side.name} />
      <span className="match-card__score" data-t={side.score} />
    </div>
  );
}

const STATE_LABEL = { final: 'Final', live: 'En juego', open: 'Abierto' } as const;

/** Tarjeta de partido: competición y ronda, estado, los dos lados y la fecha; abierta, la elección. */
function MatchCard({ card, near }: { card: WallCard; near: boolean }) {
  return (
    <div className={`match-card match-card--${card.state}`}>
      <div className="match-card__head">
        <span data-t={card.fight ? card.round : `${card.label} · ${card.round}`} />
        <b data-t={card.state === 'live' && card.clock ? card.clock : STATE_LABEL[card.state]} />
      </div>
      <Side side={card.home} fight={card.fight} near={near} />
      <Side side={card.away} fight={card.fight} near={near} />
      <div className="match-card__foot">
        <span data-t={card.when} />
        {card.state === 'open' && card.signs && (
          <span className="match-card__signs">
            <i data-t="1" />
            <i data-t="X" />
            <i data-t="2" />
          </span>
        )}
      </div>
    </div>
  );
}

function loop(cards: WallCard[]): WallCard[] {
  if (cards.length === 0) return cards;
  const once: WallCard[] = [];
  while (once.length < MIN_CARDS_PER_LOOP) once.push(...cards);
  // Dos vueltas idénticas: la animación mueve la fila media longitud y el corte no se nota.
  return [...once, ...once];
}

/**
 * Qué tarjetas de cada fila están dentro de la pantalla o a un margen de ella. Se lee del DOM (la fila
 * se mueve con una animación CSS) y solo crece: lo que ya se pidió no se vuelve a ocultar. Un
 * IntersectionObserver no sirve aquí: el héroe recorta con overflow y el margen no llegaría a las
 * tarjetas de fuera.
 */
function measureReach(wall: HTMLElement, previous: readonly Reach[]): readonly Reach[] {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  let changed = previous.length !== wall.children.length;
  const next = Array.from(wall.children).map((row, index): Reach => {
    const old = previous[index] ?? null;
    const first = row.children[0];
    const second = row.children[1];
    if (!first || !second) return old;
    const box = row.getBoundingClientRect();
    // Fila oculta (la quinta, en el ordenador) o fuera de la pantalla en vertical: no se pide nada.
    if (
      box.width === 0 ||
      box.bottom < -REACH_MARGIN_Y ||
      box.top > viewportHeight + REACH_MARGIN_Y
    ) {
      return old;
    }
    const a = first.getBoundingClientRect();
    const pitch = second.getBoundingClientRect().left - a.left;
    if (pitch <= 0) return old;
    const last = row.children.length - 1;
    const lo = Math.max(0, Math.ceil((-REACH_MARGIN_X - a.width - a.left) / pitch));
    const hi = Math.min(last, Math.floor((viewportWidth + REACH_MARGIN_X - a.left) / pitch));
    if (hi < lo) return old;
    const range: Reach = old ? [Math.min(old[0], lo), Math.max(old[1], hi)] : [lo, hi];
    if (!old || range[0] !== old[0] || range[1] !== old[1]) changed = true;
    return range;
  });
  return changed ? next : previous;
}

interface MatchWallProps {
  /** Competición de la página, en la fila de arriba. */
  lead?: WallKey;
}

export default function MatchWall({ lead }: MatchWallProps) {
  const [rows, setRows] = useState<WallRow[]>(() => snapshotRows(wallKeys(lead)));
  // Solo en el navegador: en el HTML prerenderizado el muro sería texto repetido (cientos de marcadores)
  // delante del titular, y es lo primero que leería un buscador. Ahí va el contenedor vacío.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const wallRef = useRef<HTMLDivElement>(null);
  const [reach, setReach] = useState<readonly Reach[]>([]);
  useEffect(() => {
    const wall = wallRef.current;
    if (!mounted || !wall) return;
    let waiting = false;
    const update = () => {
      waiting = false;
      setReach((previous) => measureReach(wall, previous));
    };
    // El desplazamiento y el cambio de tamaño dispararían decenas de lecturas por segundo: una por cuadro.
    const schedule = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(update);
    };
    update();
    const timer = window.setInterval(update, REACH_EVERY_MS);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [mounted, rows]);

  useEffect(() => {
    let active = true;
    fetchRows(rows)
      .then((next) => active && setRows(next))
      .catch(() => {});
    return () => {
      active = false;
    };
    // Solo al montar: la foto inicial es la base sobre la que se cambian las filas que respondan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    // Decorativo: sus textos se pintan desde data-t con CSS, así no cuentan como texto de la página
    // (buscadores, lectores, «copiar») y data-nosnippet lo deja fuera de los fragmentos de Google.
    <div className="match-wall" aria-hidden="true" data-nosnippet="" ref={wallRef}>
      {mounted &&
        rows.map((row, index) => {
          const cards = loop(row.cards);
          const range = reach[index];
          return (
            <div
              key={row.key}
              className={`match-wall__row match-wall__row--${index + 1}${index % 2 ? ' match-wall__row--reverse' : ''}`}
              style={
                {
                  '--wall-seconds': `${(cards.length / 2) * SECONDS_PER_CARD[index]}s`,
                } as React.CSSProperties
              }
            >
              {cards.map((card, n) => (
                <MatchCard
                  key={`${card.id}-${n}`}
                  card={card}
                  near={!!range && n >= range[0] && n <= range[1]}
                />
              ))}
            </div>
          );
        })}
    </div>
  );
}
