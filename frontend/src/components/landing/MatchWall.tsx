import { useEffect, useState } from 'react';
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
 */

/** Segundos que tarda en pasar cada tarjeta: la velocidad no depende de cuántos partidos tenga la ronda. */
const SECONDS_PER_CARD = [20, 16, 23, 14, 18];
/** Tarjetas mínimas por vuelta, para que la fila cubra pantallas anchas sin hueco antes de repetirse. */
const MIN_CARDS_PER_LOOP = 8;

function Side({ side, fight }: { side: WallCard['home']; fight: boolean }) {
  return (
    <div className="match-card__team">
      <span
        className={`match-card__crest${fight ? ' match-card__crest--face' : ''}`}
        style={side.logo ? { backgroundImage: `url(${side.logo})` } : undefined}
      />
      <span className="match-card__name">{side.name}</span>
      <span className="match-card__score">{side.score}</span>
    </div>
  );
}

const STATE_LABEL = { final: 'Final', live: 'En juego', open: 'Abierto' } as const;

/** Tarjeta de partido: competición y ronda, estado, los dos lados y la fecha; abierta, la elección. */
function MatchCard({ card }: { card: WallCard }) {
  return (
    <div className={`match-card match-card--${card.state}`}>
      <div className="match-card__head">
        <span>{card.fight ? card.round : `${card.label} · ${card.round}`}</span>
        <b>{card.state === 'live' && card.clock ? card.clock : STATE_LABEL[card.state]}</b>
      </div>
      <Side side={card.home} fight={card.fight} />
      <Side side={card.away} fight={card.fight} />
      <div className="match-card__foot">
        <span>{card.when}</span>
        {card.state === 'open' && card.signs && (
          <span className="match-card__signs">
            <i>1</i>
            <i>X</i>
            <i>2</i>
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
    <div className="match-wall" aria-hidden="true">
      {mounted &&
        rows.map((row, index) => {
          const cards = loop(row.cards);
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
                <MatchCard key={`${card.id}-${n}`} card={card} />
              ))}
            </div>
          );
        })}
    </div>
  );
}
