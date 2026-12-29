import { useActiveLeague } from '../../context/leagueData';
import LoadError from '../LoadError';
import PaperLoading from '../PaperLoading';
import { allowsDraw, displayRoundLabel } from '../../utils/matchday';
import { roundWord } from '../../utils/roundWord';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMatchdayStats } from '../../hooks/useMatchdayStats';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import { groupByRound, latestRound } from '../../utils/matchdayStats';
import { isApiError } from '../../services/apiError';
import MatchStatsCard from './MatchStatsCard';
import StepSelect from './StepSelect';
import { InsightsNotice } from './InsightCard';

/**
 * Estadísticas de una liga por jornadas: por cada partido que ya ha empezado, qué ha
 * pronosticado la liga. Antes del pitido inicial los pronósticos de los demás están ocultos.
 */
export default function MatchdayStatsView({ groupId }: { groupId: string }) {
  const { data, isPending, error, isLoadingError, refetch } = useMatchdayStats(groupId);
  const { leagueKind, activeGroupPoolFormat } = useActiveLeague();
  const survivor = activeGroupPoolFormat === 'SURVIVOR';
  const fight = leagueKind === 'fightCard';
  const [params, setParams] = useSearchParams();

  const rounds = useMemo(() => groupByRound(data?.matches ?? []), [data]);
  const requested = params.get('jornada');
  const selected =
    rounds.find((r) => r.label === requested) ??
    rounds.find((r) => r.label === latestRound(rounds));

  const select = (label: string) => setParams({ jornada: label }, { replace: true });
  // Los partidos entran por el lado hacia el que se cambia de jornada (T09).
  const slide = useSlideDirection(rounds.findIndex((r) => r.label === selected?.label));

  if (isPending) {
    return <PaperLoading label="Cargando estadísticas de la jornada" embedded />;
  }
  if (isApiError(error, 403)) {
    return (
      <InsightsNotice title="No se han podido cargar las estadísticas">
        Solo los miembros de la liga pueden verlas.
      </InsightsNotice>
    );
  }
  if (isLoadingError) {
    return <LoadError message="No se pudieron cargar las estadísticas." onRetry={refetch} />;
  }
  if (!selected) {
    return (
      <InsightsNotice title="Todavía no hay partidos que mostrar">
        Se ven cuando se cierra cada partido.
      </InsightsNotice>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <StepSelect
        label={roundWord(selected.label, fight)}
        options={rounds.map((r) => ({ value: r.label, label: displayRoundLabel(r.label) }))}
        value={selected.label}
        onChange={select}
      />
      <div
        key={selected.label}
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 ${slide}`}
      >
        {selected.matches.map((m) => (
          <MatchStatsCard
            key={m.matchId}
            match={m}
            members={data.members}
            // Por partido: una liga puede juntar fútbol y NFL.
            twoWay={survivor || fight || !allowsDraw(m.sport)}
            fight={fight}
            survivor={survivor}
          />
        ))}
      </div>
    </div>
  );
}
