import type { AdminMisplacedMatch } from '../../types/api';
import { displayRoundLabel } from '../../utils/matchday';
import LoadError from '../LoadError';
import { dateTime } from './adminFormat';

export const ADMIN_MISPLACED_MATCHES_KEY = ['admin', 'misplaced-matches'] as const;

const KIND_LABELS: Record<AdminMisplacedMatch['kind'], string> = {
  ADVANCED: 'Adelantado',
  LATE: 'Aplazado',
  POSTPONED: 'Aplazado sin fecha',
};

function MisplacedCard({ row }: { row: AdminMisplacedMatch }) {
  return (
    <li className="league-admin-card admin-incident">
      <div className="league-admin-card-head">
        <h3 className="admin-section-title">{row.match}</h3>
        <span className="admin-pill">{KIND_LABELS[row.kind]}</span>
      </div>
      <p className="admin-section-hint">
        {row.competition} · {displayRoundLabel(row.round)}
        {row.matchDate ? ` · ${dateTime.format(new Date(row.matchDate))}` : ''}
      </p>
      <p className="admin-section-hint">
        {row.playedInRound
          ? `Se juega con la ${row.playedInRound.toLowerCase()}.`
          : 'Aún sin fecha nueva.'}
      </p>
    </li>
  );
}

function Group({
  id,
  title,
  empty,
  rows,
}: {
  id: string;
  title: string;
  empty: string;
  rows: AdminMisplacedMatch[];
}) {
  return (
    <section aria-labelledby={id}>
      <h2 className="admin-section-title" id={id}>
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="admin-table-empty">{empty}</p>
      ) : (
        <ul className="admin-incident-list">
          {rows.map((row) => (
            <MisplacedCard key={`${row.kind}-${row.matchId}`} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Partidos que no se juegan con su jornada en las competiciones de las ligas activas: los adelantados
 * (dos de la jornada 23 antes de la 15) y los aplazados. Solo informa; no hay nada que resolver.
 */
export default function AdminMisplacedMatches({
  rows,
  isError,
}: {
  rows: AdminMisplacedMatch[] | undefined;
  isError: boolean;
}) {
  if (isError) {
    return <LoadError message="No se pudieron cargar los partidos fuera de su jornada." />;
  }
  if (!rows) {
    return <p role="status">Cargando partidos fuera de su jornada…</p>;
  }
  return (
    <div className="admin-incidents">
      <Group
        id="admin-misplaced-advanced"
        title="Partidos adelantados"
        empty="Ningún partido adelantado."
        rows={rows.filter((row) => row.kind === 'ADVANCED')}
      />
      <Group
        id="admin-misplaced-postponed"
        title="Partidos aplazados"
        empty="Ningún partido aplazado."
        rows={rows.filter((row) => row.kind !== 'ADVANCED')}
      />
    </div>
  );
}
