import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import PersonCard from './PersonCard';
import { UserAvatar } from './Avatar';
import ZoomableAvatar from './ZoomableAvatar';
import { useActiveLeague, useLeagueRanking, useSession } from '../context/leagueData';
import { displayRoundLabel } from '../utils/matchday';
import type { MatchdayPoints, ParticipantScore } from '../types/api';
import { nobodyHasScored, rankByTotal } from '../utils/leaderboardRank';

export interface PlayerRef {
  userId?: number | string | null;
  name: string;
  avatarUrl?: string | null;
  /** Pronóstico concreto; sin él se busca el mejor del jugador en la liga activa. */
  predictionId?: number | string | null;
  /** Acción del pie del cromo, p. ej. abrir su predicción desde la clasificación. */
  action?: { label: string; run: () => void };
}

type OpenPlayer = (player: PlayerRef) => void;

const Cards = createContext<OpenPlayer | null>(null);

/** Abre el cromo de un jugador; sin proveedor (vistas sueltas, tests) no hay cromo que abrir. */
export const usePlayerCard = () => useContext(Cards);

const RECENT = 6;
const average = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

/** Monta el cromo de jugador para toda la app: cualquier foto o nombre puede abrirlo. */
export function PlayerCards({ children }: { children: ReactNode }) {
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  return (
    <Cards.Provider value={setPlayer}>
      {children}
      {player && <PlayerCard player={player} onClose={() => setPlayer(null)} />}
    </Cards.Provider>
  );
}

/**
 * Foto del jugador. Con proveedor abre su cromo (tenga foto o no) y, dentro del cromo, la foto
 * se amplía; sin proveedor se amplía directamente. El clic no pasa a la fila que la contiene.
 * Va junto a `PlayerName`, que abre lo mismo: con teclado y lector solo cuenta el nombre, salvo
 * que la foto vaya `alone`.
 */
export function PlayerAvatar({
  url,
  name,
  userId,
  size,
  predictionId,
  action,
  alone = false,
}: {
  url: string | null | undefined;
  name: string;
  userId?: number | string | null;
  size?: number;
  predictionId?: number | string | null;
  action?: PlayerRef['action'];
  /** Sin el nombre al lado como enlace: la foto es la única forma de abrir el cromo. */
  alone?: boolean;
}) {
  const open = usePlayerCard();
  if (!open) return <ZoomableAvatar url={url} name={name} userId={userId} size={size} />;
  return (
    <button
      type="button"
      className="sheet-person-photo"
      onClick={(event) => {
        event.stopPropagation();
        open({ userId, name, avatarUrl: url, predictionId, action });
      }}
      {...(alone
        ? { 'aria-label': `Ver el cromo de ${name}` }
        : { tabIndex: -1, 'aria-hidden': true })}
    >
      <UserAvatar url={url} userId={userId} name={name} size={size} />
    </button>
  );
}

/** Nombre que abre el cromo del jugador; sin proveedor queda como texto. */
export function PlayerName({
  name,
  userId,
  avatarUrl,
  predictionId,
  action,
  className,
  children,
}: {
  name: string;
  userId?: number | string | null;
  avatarUrl?: string | null;
  predictionId?: number | string | null;
  action?: PlayerRef['action'];
  className?: string;
  children?: ReactNode;
}) {
  const open = usePlayerCard();
  if (!open) return <span className={className}>{children ?? name}</span>;
  return (
    <button
      type="button"
      className={`player-link${className ? ` ${className}` : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        open({ userId, name, avatarUrl, predictionId, action });
      }}
      aria-label={`Ver el cromo de ${name}`}
    >
      {children ?? name}
    </button>
  );
}

/** Puntos con su unidad: «18 pts», «1 pt». */
const pts = (value: number, text = String(value)) => `${text} ${value === 1 ? 'pt' : 'pts'}`;

/** Las jornadas terminadas desde la primera en que puntuó cada uno: antes quizá aún no jugaba. */
function playedSince(ids: number[], matchdays: MatchdayPoints[]) {
  const finished = matchdays.filter((matchday) => matchday.finished);
  const first = ids.map((id) =>
    finished.findIndex((matchday) => String(id) in matchday.pointsByPrediction),
  );
  return first.includes(-1) ? [] : finished.slice(Math.max(...first));
}

/** Jornadas que ha ganado cada uno al otro. El servidor solo manda los puntos positivos: sin dato son 0. */
function duel(mine: number, theirs: number, matchdays: MatchdayPoints[]) {
  let won = 0;
  let lost = 0;
  playedSince([mine, theirs], matchdays).forEach(({ pointsByPrediction }) => {
    const diff =
      (pointsByPrediction[String(mine)] ?? 0) - (pointsByPrediction[String(theirs)] ?? 0);
    if (diff > 0) won++;
    else if (diff < 0) lost++;
  });
  return won + lost > 0 ? { won, lost } : null;
}

function matchdayStats(
  row: ParticipantScore,
  rows: ParticipantScore[],
  matchdays: MatchdayPoints[],
) {
  const { id } = row;
  const paidIds = rows.filter((row) => !row.pending).map((row) => String(row.id));
  // Una jornada a cero también cuenta en la media; a quien ya está eliminado, no.
  const played = playedSince([id], matchdays).filter(
    (matchday) => !row.eliminated || String(id) in matchday.pointsByPrediction,
  );
  const entries = played.map((matchday) => {
    const points = matchday.pointsByPrediction[String(id)] ?? 0;
    // Puesto en la jornada entre los que han pagado: los empates lo comparten.
    const higher = new Set(
      paidIds.map((key) => matchday.pointsByPrediction[key] ?? 0).filter((other) => other > points),
    );
    const first = higher.size + 1;
    const place = nobodyHasScored(first, points) ? null : first;
    return {
      label: displayRoundLabel(matchday.label),
      points,
      place,
      won: place === 1,
    };
  });
  const best = entries.reduce<(typeof entries)[number] | null>(
    (top, entry) => (!top || entry.points > top.points ? entry : top),
    null,
  );
  return {
    count: entries.length,
    wins: entries.filter((entry) => entry.won).length,
    best,
    mean: entries.length
      ? entries.reduce((sum, entry) => sum + entry.points, 0) / entries.length
      : 0,
    recent: entries.slice(-RECENT).reverse(),
  };
}

function PlayerCard({ player, onClose }: { player: PlayerRef; onClose: () => void }) {
  const { leaderboardData, leaderboardMatchdays } = useLeagueRanking();
  const { userId: myId } = useSession();
  // En el póker y en los juegos no hay predicciones que echar en falta: el cromo queda con foto y nombre.
  const { leagueKind } = useActiveLeague();
  const predicts = !['poker', 'scoreboard', 'tournament'].includes(leagueKind);
  const { row, rank, stats, versus } = useMemo(() => {
    const rows = leaderboardData as ParticipantScore[];
    const byRank = rankByTotal(rows);
    // Con varias predicciones y sin una concreta, la mejor colocada.
    const best = (own: ParticipantScore[]) => [...own].sort((a, b) => b.total - a.total)[0] ?? null;
    const bestOf = (who: number | string | null | undefined) =>
      who ? best(rows.filter((entry) => String(entry.userId) === String(who))) : null;
    const found =
      player.predictionId != null
        ? (rows.find((entry) => String(entry.id) === String(player.predictionId)) ?? null)
        : bestOf(player.userId);
    const mine = bestOf(myId);
    const rivals =
      found &&
      mine &&
      String(found.userId) !== String(myId) &&
      [found, mine].every((entry) => !entry.pending && !entry.eliminated);
    return {
      row: found,
      rank: found ? (byRank.get(found) ?? null) : null,
      stats: found ? matchdayStats(found, rows, leaderboardMatchdays as MatchdayPoints[]) : null,
      versus: rivals ? duel(mine.id, found.id, leaderboardMatchdays as MatchdayPoints[]) : null,
    };
  }, [leaderboardData, leaderboardMatchdays, player.predictionId, player.userId, myId]);

  const unscored = nobodyHasScored(rank, row?.total);
  const name = player.name;
  const avatarUrl = player.avatarUrl ?? row?.avatarUrl ?? null;
  const userId = player.userId ?? row?.userId ?? null;
  const weeks = /^semana/i.test(displayRoundLabel(leaderboardMatchdays[0]?.label ?? ''));
  const unit = weeks ? 'semana' : 'jornada';
  const Units = weeks ? 'Semanas' : 'Jornadas';
  const cells = row
    ? [
        { label: 'Puntos', value: pts(row.total) },
        { label: 'Puesto', value: unscored ? '—' : rank ? `${rank}.º` : 'Sin pagar' },
        ...(stats && stats.count > 0
          ? [
              { label: `${Units} ganadas`, value: String(stats.wins) },
              {
                label: `Media por ${unit}`,
                value: pts(stats.mean, average.format(stats.mean)),
              },
              ...(stats.best
                ? [
                    {
                      label: `Mejor ${unit}`,
                      value: `${pts(stats.best.points)} · ${stats.best.label}`,
                    },
                  ]
                : []),
            ]
          : []),
      ]
    : [];

  return (
    <PersonCard
      label={`Cromo de ${name}`}
      name={name}
      rank={unscored ? null : rank}
      avatar={<ZoomableAvatar url={avatarUrl} name={name} userId={userId} size={112} />}
      stats={row ? cells : undefined}
      summary={
        versus && (
          <p className="player-card-summary">
            <span aria-hidden="true">{`${Units}: tú ${versus.won} – ${versus.lost}`}</span>
            <span className="sr-only">
              {`${Units} ganadas entre los dos: tú ${versus.won}, ${name} ${versus.lost}`}
            </span>
          </p>
        )
      }
      recent={
        stats
          ? {
              title: `Últimas ${unit}s`,
              label: `Puesto y puntos en las últimas ${unit}s, de la más reciente a la más antigua`,
              items: stats.recent.map((entry) => ({
                key: entry.label,
                place: entry.place,
                podium: entry.points > 0 && entry.place !== null && entry.place <= 3,
                title: `${entry.label} · ${entry.place === null ? '' : `${entry.place}.º con `}${pts(entry.points)}`,
                detail: pts(entry.points),
              })),
            }
          : undefined
      }
      empty={predicts && <p className="player-card-summary">Aún sin predicción en esta liga.</p>}
      footer={
        player.action && (
          <button
            type="button"
            className="glass-btn primary-btn player-card-action"
            onClick={() => {
              const run = player.action?.run;
              onClose();
              run?.();
            }}
          >
            {player.action.label}
          </button>
        )
      }
      onClose={onClose}
    />
  );
}
