import type { ReactNode } from 'react';
import type { MiniStandingRow } from '../../../hooks/useLeagueHomeData';
import AnimatedNumber from '../../AnimatedNumber';
import { PlayerAvatar, PlayerName, type PlayerRef } from '../../PlayerCard';

/** Fila compacta con posición, nombre y valor; la usan el ranking y la tabla de equipos. */
export default function MiniRow({
  rank,
  name,
  crest,
  detail,
  value,
  highlighted = false,
  player,
  points,
  flipKey,
}: Pick<MiniStandingRow, 'name' | 'detail' | 'value'> & {
  /** Puntos de la fila: cuentan del valor anterior al nuevo en vez de saltar (sustituye a `value`). */
  points?: number;
  /** Clave de la fila para que se deslice al reordenarse (useFlip del contenedor). */
  flipKey?: string;
  /** Puesto, o «-» para quien no tiene puesto (cuota pendiente). */
  rank: number | string;
  crest?: ReactNode;
  highlighted?: boolean;
  /** Jugador de la fila: su foto y su nombre abren su cromo. */
  player?: PlayerRef;
}) {
  const nameClass = `text-[0.875rem] text-main overflow-hidden text-ellipsis whitespace-nowrap ${highlighted ? 'font-bold' : 'font-semibold'}`;
  return (
    <li
      data-flip-key={flipKey}
      className={`home-mini-row${highlighted ? ' is-me' : ''} flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-[8px] border bg-none ${highlighted ? 'border-[var(--marker-ink)]' : 'bg-[rgb(var(--ink-rgb)/0.04)] border-transparent'}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-4 text-center text-[0.8125rem] text-muted shrink-0 tabular-nums">
          {rank}
        </span>
        {crest}
        {player ? (
          <>
            <PlayerAvatar
              url={player.avatarUrl}
              name={player.name}
              userId={player.userId}
              predictionId={player.predictionId}
              size={22}
            />
            <PlayerName {...player} className={nameClass}>
              {name}
            </PlayerName>
          </>
        ) : (
          <span className={nameClass}>{name}</span>
        )}
      </div>
      <div className="flex gap-2.5 text-[0.875rem] items-baseline shrink-0">
        {detail && <span className="text-muted text-[0.75rem]">{detail}</span>}
        <span className="font-extrabold text-main tabular-nums">
          {points === undefined ? (
            value
          ) : (
            <>
              <AnimatedNumber value={points} /> pts
            </>
          )}
        </span>
      </div>
    </li>
  );
}
