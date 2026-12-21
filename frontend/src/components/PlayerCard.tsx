import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import PersonCard from './PersonCard';
import { UserAvatar } from './Avatar';
import ZoomableAvatar from './ZoomableAvatar';
import { useLeagueRanking } from '../context/leagueData';
import { displayRoundLabel } from '../utils/matchday';
import type { MatchdayPoints, ParticipantScore } from '../types/api';
import { rankByTotal } from '../utils/leaderboardRank';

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
 */
export function PlayerAvatar({
  url,
  name,
  userId,
  size,
  predictionId,
  action,
}: {
  url: string | null | undefined;
  name: string;
  userId?: number | string | null;
  size?: number;
  predictionId?: number | string | null;
  action?: PlayerRef['action'];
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
      aria-label={`Ver el cromo de ${name}`}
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

function matchdayStats(id: number, rows: ParticipantScore[], matchdays: MatchdayPoints[]) {
  const paidIds = rows.filter((row) => !row.pending).map((row) => String(row.id));
  const played = matchdays.filter(
    (matchday) => matchday.finished && String(id) in matchday.pointsByPrediction,
  );
  const entries = played.map((matchday) => {
    const points = matchday.pointsByPrediction[String(id)] ?? 0;
    // Puesto en la jornada entre los que han pagado: los empates lo comparten.
    const higher = new Set(
      paidIds.map((key) => matchday.pointsByPrediction[key] ?? 0).filter((other) => other > points),
    );
    const place = higher.size + 1;
    return {
      label: displayRoundLabel(matchday.label),
      points,
      place,
      won: points > 0 && place === 1,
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
  const { row, rank, stats } = useMemo(() => {
    const rows = leaderboardData as ParticipantScore[];
    const byRank = rankByTotal(rows);
    const own = rows.filter((entry) =>
      player.predictionId != null
        ? String(entry.id) === String(player.predictionId)
        : player.userId != null && String(entry.userId) === String(player.userId),
    );
    // Con varias predicciones y sin una concreta, la mejor colocada.
    const found = [...own].sort((a, b) => b.total - a.total)[0] ?? null;
    return {
      row: found,
      rank: found ? (byRank.get(found) ?? null) : null,
      stats: found ? matchdayStats(found.id, rows, leaderboardMatchdays as MatchdayPoints[]) : null,
    };
  }, [leaderboardData, leaderboardMatchdays, player.predictionId, player.userId]);

  const name = player.name;
  const avatarUrl = player.avatarUrl ?? row?.avatarUrl ?? null;
  const userId = player.userId ?? row?.userId ?? null;
  const cells = row
    ? [
        { label: 'Puntos', value: pts(row.total) },
        { label: 'Puesto', value: rank ? `${rank}.º` : 'Sin pagar' },
        ...(stats && stats.count > 0
          ? [
              { label: 'Jornadas ganadas', value: String(stats.wins) },
              {
                label: 'Media por jornada',
                value: pts(stats.mean, average.format(stats.mean)),
              },
              ...(stats.best
                ? [
                    {
                      label: 'Mejor jornada',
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
      rank={rank}
      avatar={<ZoomableAvatar url={avatarUrl} name={name} userId={userId} size={112} />}
      stats={row ? cells : undefined}
      recent={
        stats
          ? {
              title: 'Últimas jornadas',
              label: 'Puesto y puntos en las últimas jornadas, de la más reciente a la más antigua',
              items: stats.recent.map((entry) => ({
                key: entry.label,
                place: entry.place,
                podium: entry.points > 0 && entry.place <= 3,
                title: `${entry.label} · ${entry.place}.º con ${pts(entry.points)}`,
                detail: pts(entry.points),
              })),
            }
          : undefined
      }
      empty={<p className="player-card-summary">Aún sin predicción en esta liga.</p>}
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
