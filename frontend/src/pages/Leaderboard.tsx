import { useCallback, useEffect, useMemo, useState, Suspense } from 'react';
import { lazyPage } from '../services/chunkReload';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import LeagueLoadState from '../components/LeagueLoadState';
import LoadError from '../components/LoadError';
import { NoLeagueState } from '../components/NoLeagueState';
import { BarChart3, Columns3, Search, Share2 } from 'lucide-react';
import MatchdayPodium from '../components/MatchdayPodium';
import PaperLoading from '../components/PaperLoading';
import Tabs from '../components/Tabs';
import LeaderboardSkeleton from '../components/leaderboard/LeaderboardSkeleton';
import RankingLive from '../components/leaderboard/RankingLive';
import LeaderboardTable from '../components/leaderboard/LeaderboardTable';
import MatchdaySummary from '../components/leaderboard/MatchdaySummary';
import { leaderboardColumns } from '../components/leaderboard/leaderboardColumns';
import { useLeaderboard, type LeaderboardRow } from '../hooks/useLeaderboard';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  usePredictionViewer,
  useSession,
} from '../context/leagueData';
import { useRequestedGroup } from '../hooks/useRequestedGroup';
import { useSlideDirection } from '../hooks/useSlideDirection';
import type { MatchdayPoints } from '../types/api';
import { displayRoundLabel } from '../utils/matchday';
import type { LeagueKind } from '../context/leagueKind';
import { LEAGUE_INSIGHTS } from '../context/leagueInsights';
import { celebrate } from '../utils/celebrate';
import { useKeepRound } from '../utils/keptRound';

/** Solo lo abren las ligas de juegos de mesa: las demás no descargan su código. */
const BoardRanking = lazyPage(() => import('./BoardRanking'));
const EvolutionChart = lazyPage(() => import('../components/EvolutionChart'));

type RankingTab = 'table' | 'evolution';

/** Cómo es la clasificación de cada clase de liga. */
interface RankingLayout {
  /** Suma por jornada (o por Gran Premio): desglose por jornada, sin gráfica ni podio general. */
  byRound: boolean;
  /** Cuadro propio: sus columnas de rondas. */
  ownBracket: boolean;
  /** Adónde lleva tocar una fila: sus predicciones o el visor de su cuadro. */
  openRow: '/jornadas' | 'viewer' | null;
  /** Columna de puntos de la jornada (no en la Fórmula 1). */
  roundPointsColumn: boolean;
  /** Temporada completa: una columna por fase que juega la liga. */
  season?: boolean;
}

const NO_RANKING: RankingLayout = {
  byRound: false,
  ownBracket: false,
  openRow: null,
  roundPointsColumn: false,
};
const OWN_BRACKET_RANKING: RankingLayout = {
  byRound: false,
  ownBracket: true,
  openRow: 'viewer',
  roundPointsColumn: false,
};
const MATCHDAY_RANKING: RankingLayout = {
  byRound: true,
  ownBracket: false,
  openRow: '/jornadas',
  roundPointsColumn: true,
};

const RANKING_LAYOUT: Record<LeagueKind, RankingLayout> = {
  groupStage: {
    byRound: false,
    ownBracket: false,
    openRow: 'viewer',
    roundPointsColumn: false,
  },
  customBracket: OWN_BRACKET_RANKING,
  ownBracket: OWN_BRACKET_RANKING,
  knockoutDraw: OWN_BRACKET_RANKING,
  // Temporada completa: total y una columna por fase; la fila abre su porra (zonas y cruces).
  season: { ...NO_RANKING, openRow: 'viewer', season: true },
  matchday: MATCHDAY_RANKING,
  fightCard: MATCHDAY_RANKING,
  tennisDraw: MATCHDAY_RANKING,
  // En la Fórmula 1 no hay una página con las predicciones de cada participante: se ven en cada Gran
  // Premio, en «Predicciones de la liga». Abrir una fila llevaría a las propias.
  grandPrix: { ...MATCHDAY_RANKING, openRow: null, roundPointsColumn: false },
  loading: NO_RANKING,
  error: NO_RANKING,
  none: NO_RANKING,
  unknown: NO_RANKING,
  scoreboard: NO_RANKING,
  tournament: NO_RANKING,
  poker: NO_RANKING,
};

/**
 * Abre la jornada de `?jornada=` (desde el aviso de fin de jornada) en cuanto la liga la tiene.
 * Espera mientras se cambia a la liga del aviso, para no buscarla entre las de la anterior.
 */
function useRequestedMatchday(
  waiting: boolean,
  matchdays: MatchdayPoints[],
  select: (label: string) => void,
) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('jornada');
  useEffect(() => {
    if (!requested || waiting || !matchdays.some((matchday) => matchday.label === requested)) {
      return;
    }
    select(requested);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('jornada');
        return next;
      },
      { replace: true },
    );
  }, [requested, waiting, matchdays, select, setParams]);
}

/** Clasificación de la liga activa (tabla y gráfica). */
function LeagueLeaderboard() {
  const {
    results,
    loading,
    activeGroupId,
    activeGroupPichichi,
    activeGroupScorerPick,
    activeGroupPoolFormat,
    userId,
    userName,
    sharing,
    handleShare,
    validResults,
    sortColumn,
    view,
    handleSort,
    matchdays,
    currentMatchday,
    selectedMatchday,
    selectedMatchdayInfo,
    matchdayStats,
    canGoPrevMatchday,
    canGoNextMatchday,
    handleSelectMatchday,
    handleRankingView,
    handleStepMatchday,
  } = useLeaderboard();
  const { userGroups, leagueKind, groupError, activeTournamentRounds, activeGroupSeasonPhases } =
    useActiveLeague();
  const { setViewerPredictionId } = usePredictionViewer();
  const { leaderboardError, retryLeaderboard } = useLeagueRanking();

  const navigate = useNavigate();
  const activeGroup = userGroups.find((group) => String(group.id) === String(activeGroupId));
  const administers = Boolean(
    activeGroup &&
    userId &&
    (String(activeGroup.adminUserId) === String(userId) ||
      activeGroup.adminUserIds?.some((id) => String(id) === String(userId))),
  );
  const [activeTab, setActiveTab] = useState<RankingTab>('table');
  // Los partidos solo los usa la gráfica.
  const { allGames, loading: loadingGames } = useLeagueMatches(activeTab === 'evolution');
  // Tabla y Gráfica entran por el lado hacia el que se cambia de pestaña (T09).
  const tabSlide = useSlideDirection(activeTab === 'table' ? 0 : 1);
  // En móvil el desglose por fase va oculto hasta que se pide.
  const [showDetail, setShowDetail] = useState(false);
  const switchingGroup = useRequestedGroup();
  useRequestedMatchday(switchingGroup || loading, matchdays, handleSelectMatchday);
  useKeepRound(
    activeGroupId,
    switchingGroup || loading ? undefined : sortColumn === 'matchday' ? selectedMatchday : null,
  );

  // Hito raro (O6): ganar una jornada ya terminada. Una vez por liga, persona y jornada.
  const wonMatchdayLabel =
    view.matchday?.finished && view.column === 'matchday' && matchdayStats?.myRank === 1
      ? view.matchday.label
      : null;
  useEffect(() => {
    if (!wonMatchdayLabel || !activeGroupId || !userId || loading || switchingGroup) return;
    celebrate({ key: `matchday-win:${activeGroupId}:${userId}:${wonMatchdayLabel}` });
  }, [wonMatchdayLabel, activeGroupId, userId, loading, switchingGroup]);

  const layout = RANKING_LAYOUT[leagueKind];
  const knockoutsOnly = leagueKind === 'groupStage' && activeGroupPoolFormat === 'KNOCKOUTS_ONLY';
  const isMatchday = layout.byRound;
  const summaryMatchday = selectedMatchdayInfo || currentMatchday;
  // La tabla y el podio van un instante por detrás de las pestañas (`view`): lo suyo sale de ahí, y
  // no cambia mientras tanto para que tocar una pestaña no los repinte.
  const viewMatchday = view.matchday || currentMatchday;
  const viewLabel = view.matchday?.label ?? null;
  const ownBracketHasGroupPoints = validResults.some((row) => (row.points.r1 ?? 0) !== 0);
  const columns = useMemo(
    () =>
      leaderboardColumns({
        isMatchday: layout.byRound,
        ownBracket: layout.ownBracket,
        pichichi: activeGroupPichichi || activeGroupScorerPick,
        ownBracketHasGroupPoints,
        selectedMatchday: viewLabel,
        roundPointsColumn: layout.roundPointsColumn,
        tournament: activeTournamentRounds,
        knockoutsOnly,
        seasonPhases: layout.season ? activeGroupSeasonPhases : undefined,
      }),
    [
      layout,
      activeGroupPichichi,
      activeGroupScorerPick,
      ownBracketHasGroupPoints,
      viewLabel,
      activeTournamentRounds,
      knockoutsOnly,
      activeGroupSeasonPhases,
    ],
  );
  const openRow = useCallback(
    (row: LeaderboardRow) => {
      if (layout.openRow === 'viewer') setViewerPredictionId(row.id ?? null);
      // En las ligas por jornadas se abre la jornada del ranking: ahí se ve qué predijo cada uno.
      else if (layout.openRow) {
        void navigate(
          layout.openRow,
          viewMatchday
            ? {
                state: {
                  group: activeGroupId,
                  round: viewMatchday.label,
                  focus: row.userId != null ? { userId: row.userId, name: row.name } : undefined,
                },
              }
            : undefined,
        );
      }
    },
    [layout, viewMatchday, navigate, setViewerPredictionId, activeGroupId],
  );

  if (loading || switchingGroup) return <LeaderboardSkeleton />;
  if (!activeGroupId) return <NoLeagueState title="Clasificación" what="la clasificación" />;
  // Sin la liga no hay ranking que pedir: ha fallado, no es que no participe nadie.
  if (leagueKind === 'error') return <LeagueLoadState error={groupError} />;
  // Una liga de juegos de mesa no tiene predicciones: su ranking son las partidas ganadas.
  if (leagueKind === 'scoreboard')
    return (
      <Suspense fallback={<PaperLoading label="Cargando el ranking" />}>
        <BoardRanking leagueId={activeGroupId} />
      </Suspense>
    );
  if (leagueKind === 'poker') return <Navigate to="/" replace />;
  // Sin respuesta no se sabe quién participa: se dice que ha fallado, no que no hay nadie.
  if (leaderboardError)
    return <LoadError message="No se pudo cargar la clasificación." onRetry={retryLeaderboard} />;

  // Enlaces a Estadísticas y al Buscador: solo en las clases de liga que tienen esas pantallas.
  const insights = LEAGUE_INSIGHTS[leagueKind];
  const insightLinks = insights.stats && (
    <nav aria-label="Estadísticas de la liga" className="contents">
      <Link to="/stats" className="ranking-secondary-link">
        <BarChart3 size={16} aria-hidden="true" />
        {insights.stats}
      </Link>
      {insights.search && (
        <Link to="/search" className="ranking-secondary-link">
          <Search size={16} aria-hidden="true" />
          Buscador
        </Link>
      )}
    </nav>
  );
  // Clasificación de la jornada elegida en vez de la general (se activa al cambiar de jornada).
  const byMatchday = isMatchday && Boolean(summaryMatchday) && sortColumn === 'matchday';
  const matchdayName = summaryMatchday ? displayRoundLabel(summaryMatchday.label) : '';
  const viewByMatchday = isMatchday && Boolean(viewMatchday) && view.column === 'matchday';
  const viewName = viewMatchday ? displayRoundLabel(viewMatchday.label) : '';
  const showsChart = !isMatchday && activeTab === 'evolution';

  return (
    <section id="view-leaderboard" className="view-section block content-in">
      {isMatchday && summaryMatchday && (
        <MatchdaySummary
          matchday={summaryMatchday}
          matchdays={matchdays}
          selectedLabel={selectedMatchday}
          canGoPrev={canGoPrevMatchday}
          canGoNext={canGoNextMatchday}
          onSelect={handleSelectMatchday}
          onStep={handleStepMatchday}
          fightCard={leagueKind === 'fightCard'}
        />
      )}
      <div
        className={`table-container paper-panel album-sheet max-w-350 my-0 mx-auto ${showDetail ? 'show-detail' : ''}`}
      >
        <div className="matchday-ranking-heading">
          <h1 className="poster-title">
            {byMatchday ? `Clasificación · ${matchdayName}` : 'Clasificación general'}
          </h1>
          {(!byMatchday || summaryMatchday?.current) && <RankingLive />}
          <button
            type="button"
            id="btn-share-wa"
            className="matchday-ranking-share"
            onClick={handleShare}
            disabled={sharing}
            aria-busy={sharing}
            aria-label="Compartir clasificación"
          >
            <Share2 size={18} aria-hidden="true" />
            <span>{sharing ? 'Generando…' : 'Compartir'}</span>
          </button>
        </div>
        {!isMatchday && (
          <Tabs
            className="mb-3 max-w-105"
            aria-label="Vista de la clasificación"
            fill
            idPrefix="leaderboard-tab"
            panelId={() => 'leaderboard-panel'}
            items={[
              { id: 'table', label: 'Ranking' },
              { id: 'evolution', label: 'Gráfica' },
            ]}
            value={activeTab}
            onChange={setActiveTab}
          />
        )}
        {isMatchday && summaryMatchday && (
          <Tabs
            className="mb-3 max-w-105"
            aria-label="Clasificación"
            fill
            items={[
              { id: 'general', label: 'General' },
              { id: 'matchday', label: matchdayName },
            ]}
            value={byMatchday ? 'matchday' : 'general'}
            onChange={handleRankingView}
          />
        )}
        {(!isMatchday || !summaryMatchday) && (
          <div className="ranking-secondary-links">
            {insightLinks}
            {!isMatchday && !showsChart && (
              <button
                type="button"
                className="ranking-secondary-link lb-detail-toggle"
                aria-pressed={showDetail}
                onClick={() => setShowDetail((v) => !v)}
              >
                <Columns3 size={16} aria-hidden="true" />
                Desglose
              </button>
            )}
          </div>
        )}

        <div
          id="leaderboard-panel"
          role={isMatchday ? 'region' : 'tabpanel'}
          aria-label={isMatchday ? 'Clasificación' : undefined}
          aria-labelledby={isMatchday ? undefined : `leaderboard-tab-${activeTab}`}
          tabIndex={isMatchday ? undefined : 0}
        >
          <div key={activeTab} className={tabSlide}>
            {showsChart && loadingGames ? (
              <PaperLoading embedded label="Cargando gráfica" />
            ) : showsChart ? (
              <Suspense fallback={<PaperLoading embedded label="Cargando gráfica" />}>
                <EvolutionChart
                  groupId={activeGroupId}
                  validResults={validResults}
                  userName={userName}
                  allGames={allGames}
                  tournament={activeTournamentRounds}
                  leagueKind={leagueKind}
                  knockoutsOnly={knockoutsOnly}
                  seasonPhases={activeGroupSeasonPhases}
                />
              </Suspense>
            ) : (
              <>
                {administers &&
                  activeGroup?.entryFee &&
                  results.length > 0 &&
                  !results.some((row) => row.paid) && (
                    <p className="lb-fee-hint" role="note">
                      Nadie figura como pagado todavía, así que el ranking no enseña puntos. Pulsa
                      «Sin pagar» en cada persona cuando te pague.
                    </p>
                  )}
                <MatchdayPodium
                  rows={results}
                  by={viewByMatchday ? 'matchday' : 'total'}
                  label={
                    viewByMatchday ? `Podio de la ${viewName}` : 'Podio de la clasificación general'
                  }
                />
                <LeaderboardTable
                  rows={results}
                  columns={columns}
                  isMatchday={isMatchday}
                  userId={userId}
                  userName={userName}
                  sortColumn={view.column}
                  sortDirection={view.direction}
                  onSort={handleSort}
                  onOpenRow={layout.openRow ? openRow : undefined}
                  markPaidIn={
                    administers && activeGroup?.entryFee ? (activeGroupId ?? undefined) : undefined
                  }
                  openRowLabel={
                    layout.openRow === '/jornadas'
                      ? viewName
                        ? `Ver lo que predijo en ${viewName}`
                        : 'Ver las jornadas'
                      : undefined
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Cada liga con lo suyo: la jornada elegida en una no vale en otra. */
export default function Leaderboard() {
  const { activeGroupId } = useSession();
  return <LeagueLeaderboard key={activeGroupId} />;
}
