import { useMemo } from 'react';
import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { useCustomLock } from '../hooks/useCustomLock';
import { logosOf } from '../utils/knockoutDraw';
import { isNbaCompetition } from '../utils/nbaPlayoffs';
import KnockoutDrawBoard from '../components/knockout/KnockoutDrawBoard';
import KnockoutDrawPending from '../components/knockout/KnockoutDrawPending';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';

/**
 * Cruces reales de unas eliminatorias sorteadas ronda a ronda (Champions, Copa del Rey…): por ronda,
 * cada cruce con sus partidos, el global y quién pasa.
 */
export default function KnockoutDrawResults() {
  const { activeGroupId } = useSession();
  const { activeCompetitionName, activeCompetitionExternalId, leagueKind } = useActiveLeague();
  const { allGames } = useLeagueMatches();
  const nba = isNbaCompetition(activeCompetitionExternalId);
  const lock = useCustomLock(activeGroupId);
  const rounds = lock.state?.knockoutRounds ?? [];
  const logos = useMemo(() => logosOf(allGames), [allGames]);

  return (
    <section
      className={`view-section active block ${rounds.length > 0 ? 'paper-panel album-sheet' : ''}`}
      aria-label={`${nba ? 'Playoffs' : 'Eliminatorias'} de ${activeCompetitionName ?? 'la competición'}`}
    >
      {/* En una temporada completa la pestaña ya lo dice. */}
      <div className={leagueKind === 'season' ? 'sr-only' : 'section-header mb-5 text-center'}>
        <h2 className="m-0 poster-title">{nba ? 'Playoffs' : 'Eliminatorias'}</h2>
        {rounds.length > 0 && activeCompetitionName && (
          <p className="text-muted mt-2">{activeCompetitionName}</p>
        )}
      </div>
      {!lock.state &&
        (lock.failed ? (
          <LoadError message="No se pudieron cargar los cruces." onRetry={lock.retry} />
        ) : (
          <PaperLoading label="Cargando cruces…" />
        ))}
      {lock.state &&
        rounds.length === 0 &&
        (nba ? (
          <p className="text-center">Los playoffs aún no tienen cruces.</p>
        ) : (
          <KnockoutDrawPending externalId={activeCompetitionExternalId} withTable />
        ))}
      {rounds.length > 0 && <KnockoutDrawBoard rounds={rounds} matches={allGames} logos={logos} />}
    </section>
  );
}
