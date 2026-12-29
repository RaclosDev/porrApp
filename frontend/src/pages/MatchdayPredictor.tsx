import LoadError from '../components/LoadError';
import { Skeleton } from '../components/SkeletonBlock';
import MatchdaySkeleton from '../components/matchday/MatchdaySkeleton';
import ManageCompetitionLink from '../components/league/ManageCompetitionLink';
import LeagueLoadState from '../components/LeagueLoadState';
import { type ReactNode } from 'react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useActiveLeague, useSession } from '../context/leagueData';
import MatchFriendsPredictionsModal from '../components/MatchFriendsPredictionsModal';
import MatchdayHeader from '../components/matchday/MatchdayHeader';
import NflByeTeams from '../components/matchday/NflByeTeams';
import RoundSelector from '../components/matchday/RoundSelector';
import StatusFilterTabs from '../components/matchday/StatusFilterTabs';
import FixtureCard from '../components/matchday/FixtureCard';
import FightCard from '../components/matchday/FightCard';
import SurvivorStatusBar from '../components/matchday/SurvivorStatusBar';
import CopyPredictions from '../components/matchday/CopyPredictions';
import ScorerPickCard from '../components/matchday/ScorerPickCard';
import GrandPrixPage from '../components/grandPrix/GrandPrixPage';
import { useMatchdayPredictor } from '../hooks/useMatchdayPredictor';
import { useQuery } from '@tanstack/react-query';
import { fetchMemberSurvivorStatus } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import { useMatchVoters } from '../hooks/useMatchVoters';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { useRequestedGroup } from '../hooks/useRequestedGroup';
import { NoLeagueState, UnsupportedLeagueState } from '../components/NoLeagueState';
import type { LeagueKind } from '../context/leagueKind';
import { useScrollToPending } from '../hooks/useScrollToPending';
import { stateIn } from '../utils/keptRound';
import { matchDayLabel, survivorUsedTeams, type StatusFilter } from '../utils/matchday';

/** Qué decir cuando la pestaña elegida no tiene partidos, en vez de dejar la lista en blanco. */
const EMPTY_FILTER_TEXT: Record<StatusFilter, string> = {
  UPCOMING: 'No queda nada por jugar.',
  PENDING: 'No queda nada por completar.',
  FINISHED: 'Todavía no hay nada finalizado.',
};

/** «Jornadas»: solo las ligas que se predicen partido a partido; el resto tiene su propia porra. */
function MatchdayPredictor() {
  const { leagueKind, groupError, activeGroupSeasonPhases } = useActiveLeague();
  const location = useLocation();
  const switchingGroup = useRequestedGroup();
  if (switchingGroup) return <LeagueLoadState />;
  const league = <LeagueMatchdays />;
  const views: Record<LeagueKind, ReactNode> = {
    loading: <LeagueLoadState />,
    error: <LeagueLoadState error={groupError} />,
    none: <NoLeagueState title="Mi porra" what="las predicciones" />,
    unknown: <UnsupportedLeagueState />,
    // Liga de juegos de mesa: no hay predicciones; su inicio es el marcador.
    scoreboard: <Navigate to="/" replace />,
    tournament: <Navigate to="/" replace />,
    poker: <Navigate to="/" replace />,
    matchday: league,
    fightCard: league,
    tennisDraw: league,
    // Temporada completa: sus jornadas son una pestaña de «Mi porra» (los avisos enlazan aquí).
    season: (
      <Navigate
        to={
          activeGroupSeasonPhases.includes('MATCHDAYS')
            ? '/prediction?fase=jornadas'
            : '/prediction'
        }
        state={location.state}
        replace
      />
    ),
    groupStage: <Navigate to="/prediction" replace />,
    customBracket: <Navigate to="/prediction" replace />,
    ownBracket: <Navigate to="/prediction" replace />,
    knockoutDraw: <Navigate to="/prediction" replace />,
    // Carreras: la predicción de cada Gran Premio (podio, pole y vuelta rápida).
    grandPrix: <GrandPrixPage />,
  };
  return views[leagueKind];
}

/** Las jornadas de la liga activa: la pantalla entera o la pestaña «Jornadas» de una temporada completa. */
export function LeagueMatchdays() {
  const { userId, userName, activeGroupId } = useSession();
  return <MatchdayLeague key={`${userId || userName}:${activeGroupId}`} />;
}

/** Persona cuyas predicciones se vienen a mirar desde el ranking. */
function focusIn(state: unknown): { userId: number; name: string } | null {
  const focus = (state as { focus?: { userId?: unknown; name?: unknown } } | null)?.focus;
  return focus && typeof focus.userId === 'number' && typeof focus.name === 'string'
    ? { userId: focus.userId, name: focus.name }
    : null;
}

/**
 * Pronósticos por jornada (1X2 y marcador exacto), partido a partido: cada uno se cierra al
 * empezar y muestra los puntos obtenidos.
 */
function MatchdayLeague() {
  const { activeGroupId, userId, userName, isAuthenticated } = useSession();
  const {
    leagueKind,
    activeGroupName,
    activeGroupIsLocked,
    activeCompetitionId,
    activeCompetitionExternalId,
    activeGroupPicksMatches,
    activeGroupScorerPick,
  } = useActiveLeague();
  // Los descansos solo se deducen si la liga lleva todos los partidos de la semana.
  const nflWeeks = activeCompetitionExternalId === 'nfl' && !activeGroupPicksMatches;
  const md = useMatchdayPredictor();
  useScrollToPending(md.firstPendingId, md.settled);
  // Desde el ranking se llega mirando a una persona: su signo se marca en cada partido cerrado.
  const location = useLocation();
  const navigate = useNavigate();
  const [focus, setFocus] = useState(() => {
    const person = focusIn(stateIn(location.state, activeGroupId));
    // Mirarse a uno mismo es ver lo propio de siempre.
    return person && String(person.userId) !== String(userId) ? person : null;
  });
  const focusSurvivor = useQuery({
    queryKey: queryKeys.survivorStatus(activeGroupId, `miembro-${focus?.userId}`),
    queryFn: () => fetchMemberSurvivorStatus(activeGroupId, focus!.userId),
    enabled: Boolean(focus && activeGroupId && md.isSurvivor),
  });
  const survivorStatus = focus ? (focusSurvivor.data ?? null) : md.survivor;
  const focusSlot = useRef<HTMLDivElement>(null);
  const [focusFloating, setFocusFloating] = useState(false);
  useEffect(() => {
    const slot = focusSlot.current;
    if (!focus || !slot || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setFocusFloating(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { rootMargin: '-64px 0px 0px 0px' },
    );
    observer.observe(slot);
    return () => observer.disconnect();
  }, [focus]);
  // Los partidos entran por el lado hacia el que se cambia de jornada (T09). La primera jornada que
  // llega al cargar no es un cambio: ni se desliza ni se remontan las tarjetas (se perdería el foco
  // o un toque en curso).
  const [firstRound, setFirstRound] = useState(md.selectedRound);
  const [navigated, setNavigated] = useState(false);
  if (firstRound === null && md.selectedRound !== null) setFirstRound(md.selectedRound);
  else if (!navigated && firstRound !== null && md.selectedRound !== firstRound) {
    setNavigated(true);
  }
  const roundSlide = useSlideDirection(md.roundIndex);
  const lockedIds = md.fixtures
    .filter((fixture) => fixture.locked || activeGroupIsLocked)
    .map((fixture) => fixture.matchId);
  const voters = useMatchVoters(activeGroupId, lockedIds, lockedIds);

  return (
    <div className="md-page paper-panel album-sheet">
      <MatchdayHeader
        title={activeGroupName || 'Jornadas'}
        isLocked={activeGroupIsLocked}
        isLoading={md.isLoading}
        // Cuenta lo que se puede predecir: lo que ya se cerró sin predicción no entra.
        predicted={md.counts.predicted}
        total={md.counts.predicted + md.counts.pending}
        watching={focus?.name}
        survivor={md.isSurvivor}
        eliminated={md.survivor?.eliminated}
        unavailable={md.isError && md.fixtures.length === 0}
        unsent={md.unsent}
        paused={md.paused}
        discardedNotice={md.discardedNotice}
        onDismissDiscarded={md.dismissDiscarded}
        saveStatus={md.saveStatus}
        errorMsg={md.saveErrorMsg}
        onRetry={md.retrySave}
      />

      {md.isSurvivor && (
        <SurvivorStatusBar
          status={survivorStatus}
          loading={focus ? focusSurvivor.isLoading : md.survivorLoading}
          name={focus?.name}
          weeks={md.weeks}
        />
      )}

      {activeGroupScorerPick && activeGroupId != null && (
        <ScorerPickCard
          groupId={activeGroupId}
          competitionId={activeCompetitionId}
          canEdit={isAuthenticated}
          focus={focus ?? undefined}
        />
      )}

      {md.isLoading && md.availableRounds.length === 0 && (
        <div className="md-round-bar" aria-hidden="true">
          <Skeleton height={44} radius={10} />
        </div>
      )}
      {md.availableRounds.length > 0 && (
        <RoundSelector
          rounds={md.availableRounds}
          selected={md.selectedRound}
          index={md.roundIndex}
          onSelect={md.setSelectedRound}
          fightCard={leagueKind === 'fightCard'}
        />
      )}

      {nflWeeks && (
        <NflByeTeams
          competitionId={activeCompetitionId}
          round={md.activeRound}
          fixtures={md.roundFixtures}
        />
      )}

      {md.fixtures.length > 0 && (
        <StatusFilterTabs
          value={md.statusFilter}
          onChange={md.setStatusFilter}
          watching={focus !== null}
          counts={md.counts}
        />
      )}

      {focus && (
        <div ref={focusSlot} className="md-focus-slot">
          <p className={`md-focus-bar${focusFloating ? ' is-floating' : ''}`} role="status">
            <span>
              Predicciones de <strong>{focus.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setFocus(null);
                md.setSelectedRound(null);
                // Recargar o volver atrás no debe enseñar otra vez a esa persona ni su jornada.
                navigate(location.pathname + location.search, {
                  replace: true,
                  state: {
                    ...(location.state as object | null),
                    focus: undefined,
                    round: undefined,
                  },
                });
              }}
            >
              Volver
            </button>
          </p>
        </div>
      )}

      {md.isLoading && <MatchdaySkeleton />}

      {md.isError && (
        <LoadError message="No se pudieron cargar los partidos." onRetry={md.refetch} />
      )}
      {!md.isLoading && !md.isError && md.fixtures.length === 0 && (
        <div className="paper-panel album-sheet text-center p-10 text-muted rounded-[12px]">
          {leagueKind === 'tennisDraw' && md.availableRounds.length === 0
            ? 'El cuadro aún no está publicado.'
            : leagueKind === 'fightCard'
              ? 'No hay veladas programadas.'
              : 'No hay partidos programados.'}
          <div>
            <ManageCompetitionLink />
          </div>
        </div>
      )}

      {!md.isLoading && md.fixtures.length > 0 && md.displayedFixtures.length === 0 && (
        <p className="m-0 py-6 text-center text-muted">{EMPTY_FILTER_TEXT[md.statusFilter]}</p>
      )}

      <div
        key={navigated ? md.selectedRound : 'first'}
        className={`flex flex-col gap-3.5 ${navigated ? roundSlide : md.isLoading ? '' : 'content-in'}`}
      >
        {md.displayedFixtures.map((fixture, index) => {
          const day = matchDayLabel(fixture.matchDate);
          const newDay =
            index === 0 || matchDayLabel(md.displayedFixtures[index - 1].matchDate) !== day;
          return (
            <Fragment key={fixture.matchId}>
              {newDay && !fixture.fight && <h2 className="match-day">{day}</h2>}
              {fixture.fight ? (
                <FightCard
                  fixture={fixture}
                  prediction={md.predictionFor(fixture.matchId)}
                  locked={fixture.locked || activeGroupIsLocked}
                  onPick={md.handleFightPick}
                  notSent={md.notSent(fixture.matchId)}
                  onShowFriends={md.setSelectedMatchForFriends}
                  focus={focus ?? undefined}
                  voters={voters.get(fixture.matchId)}
                />
              ) : (
                <FixtureCard
                  fixture={fixture}
                  prediction={md.predictionFor(fixture.matchId)}
                  locked={fixture.locked || activeGroupIsLocked}
                  onQuickSign={md.handleQuickSign}
                  onTennisPick={md.handleScorePick}
                  onScorePick={md.handleScorePick}
                  underDay
                  pending={md.pending(fixture.matchId)}
                  notSent={md.notSent(fixture.matchId)}
                  onShowFriends={md.setSelectedMatchForFriends}
                  voters={voters.get(fixture.matchId)}
                  celebrateKey={`exact:${activeGroupId}:${userId}:${fixture.matchId}`}
                  onShowVoters={md.setSelectedMatchForFriends}
                  focus={focus ?? undefined}
                  survivor={
                    md.isSurvivor
                      ? {
                          usedTeams: focus
                            ? survivorUsedTeams(survivorStatus, md.activeRound)
                            : md.usedTeams,
                          eliminated: Boolean(survivorStatus?.eliminated),
                          pickClosed: md.survivorPickClosed,
                          drawSurvives: survivorStatus?.drawSurvives,
                          onPick: md.handleSurvivorPick,
                        }
                      : undefined
                  }
                />
              )}
            </Fragment>
          );
        })}
      </div>

      {md.canCopy && md.activeRound && !focus && (
        <CopyPredictions
          key={`copiar-${md.activeRound}`}
          groupId={activeGroupId}
          round={md.activeRound}
          user={userId || userName}
        />
      )}

      <MatchFriendsPredictionsModal
        groupId={activeGroupId}
        match={md.selectedMatchForFriends}
        onClose={() => md.setSelectedMatchForFriends(null)}
      />
    </div>
  );
}

export default MatchdayPredictor;
