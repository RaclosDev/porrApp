import PaperLoading from '../components/PaperLoading';
import Tabs from '../components/Tabs';
import LeagueLoadState from '../components/LeagueLoadState';
import { Suspense, useState, useEffect, type ReactNode } from 'react';
import {
  useActiveLeague,
  useLeagueMatches,
  useMatchRadar,
  useSession,
  useTournamentData,
} from '../context/leagueData';
import { useSortedGroups } from '../hooks/useSortedGroups';
import { normalizeCountryName } from '../utils/constants';
import Flag from '../components/Flag';
import GroupMatchesModal, { type SelectedGroup } from '../components/GroupMatchesModal';
import type { TeamOdds } from '../types/api';
import BestThirdsPanel from '../components/Home/BestThirdsPanel';
import LiveMatchesPanel from '../components/Home/LiveMatchesPanel';
import TopScorersPanel from '../components/Home/TopScorersPanel';
import LeagueHomeDashboard from '../components/Home/LeagueHomeDashboard';
import LeagueClosing from '../components/league/LeagueClosing';
import { isMathematicallyEliminated, isMathematicallyQualified } from '../utils/groupStatus';
import InkStamp from '../components/InkStamp';
import { NoLeagueState, UnsupportedLeagueState } from '../components/NoLeagueState';
import type { LeagueKind } from '../context/leagueKind';
import { lazyPage } from '../services/chunkReload';
import { Link } from 'react-router-dom';

// Cada liga descarga solo su inicio: el de póker, juegos o carreras no espera a los demás ni los retrasa.
const OfficialBracket = lazyPage(() => import('./OfficialBracket'));
const GrandPrixHome = lazyPage(() => import('../components/grandPrix/GrandPrixHome'));
const BoardTable = lazyPage(() => import('./BoardTable'));
const PokerLeague = lazyPage(() => import('./PokerLeague'));

type HomeMode = 'home' | 'groups';

/**
 * Página principal (/) y fase de grupos (/grupos). La portada es la misma para todas las clases de
 * liga con calendario o cuadro (LeagueHomeDashboard); /grupos es la fase de grupos del Mundial y,
 * en los demás cuadros, su vista de resultados.
 */
function Home({ defaultMode = 'home' }: { defaultMode?: HomeMode }) {
  const { activeGroupId } = useSession();
  const { leagueKind, groupError } = useActiveLeague();
  const [viewMode, setViewMode] = useState(defaultMode);
  useEffect(() => {
    setViewMode(defaultMode);
  }, [defaultMode]);

  const home = viewMode === 'home';
  // Una liga terminada enseña su cierre (campeón, podio y compartir) justo bajo el título.
  const closing = home ? <LeagueClosing /> : null;
  const views: Record<LeagueKind, ReactNode> = {
    loading: <LeagueLoadState />,
    error: <LeagueLoadState error={groupError} />,
    none: <NoLeagueState title="Inicio" what="los partidos y el ranking" />,
    unknown: <UnsupportedLeagueState />,
    groupStage: home ? <LeagueHomeDashboard afterHero={closing} /> : <GroupStageGroups />,
    customBracket: home ? <LeagueHomeDashboard afterHero={closing} /> : <OfficialBracket />,
    ownBracket: home ? <LeagueHomeDashboard afterHero={closing} /> : <OfficialBracket />,
    knockoutDraw: home ? <LeagueHomeDashboard afterHero={closing} /> : <OfficialBracket />,
    matchday: <LeagueHomeDashboard afterHero={closing} />,
    fightCard: <LeagueHomeDashboard afterHero={closing} />,
    tennisDraw: <LeagueHomeDashboard afterHero={closing} />,
    season: <LeagueHomeDashboard afterHero={closing} />,
    // Carreras: las dos próximas, el ranking, el Mundial y las ya disputadas.
    grandPrix: <GrandPrixHome afterHero={closing} />,
    // Juegos de mesa: el inicio es el resumen de la liga (hoy, podio y último día).
    scoreboard: <BoardTable leagueId={activeGroupId} />,
    poker: activeGroupId && (
      <PokerLeague key={activeGroupId} leagueId={activeGroupId} view="home" />
    ),
    tournament: (
      <section className="paper-panel album-sheet p-6">
        <h1>Torneo de seguimiento</h1>
        <Link className="glass-btn p-3" to={`/torneos/${activeGroupId}`}>
          Abrir torneo
        </Link>
      </section>
    ),
  };
  return <Suspense fallback={<LeagueLoadState />}>{views[leagueKind]}</Suspense>;
}

/** Fase de grupos del Mundial: clasificación de cada grupo, mejores terceros, partidos y pichichi. */
function GroupStageGroups() {
  const { allGames, loading: loadingOfficial } = useLeagueMatches();
  const { matchRadar } = useMatchRadar();
  const {
    groupOdds,
    groupStandings,
    format,
    loading: loadingTournament,
    pichichi,
    topScorers,
    topScorersLoading,
    topScorersError,
    refreshTopScorers,
  } = useTournamentData();
  const loading = loadingOfficial || loadingTournament;
  const [selectedGroup, setSelectedGroup] = useState<SelectedGroup | null>(null);
  const [activeMobilePanel, setActiveMobilePanel] = useState<
    'groups' | 'thirds' | 'live' | 'scorers'
  >('groups');
  const sortedGroups = useSortedGroups();

  const hasGroupsData = groupOdds && Object.keys(groupOdds).length > 0;
  if (loading && !hasGroupsData) {
    return <PaperLoading label="Cargando grupos" />;
  }

  const renderGroup = (groupName: string, teams: TeamOdds[]) => {
    const teamsWithStats = sortedGroups[groupName] || [];

    return (
      <div
        key={groupName}
        className={`group-card paper-panel album-sheet relative cursor-pointer ${selectedGroup?.name === groupName ? 'z-[100]' : 'z-[1]'} ${selectedGroup?.name === groupName ? 'border border-accent' : ''} ${selectedGroup?.name === groupName ? '[outline:2px_solid_var(--accent-cyan)]' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`Ver detalles del grupo ${groupName}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (selectedGroup?.name === groupName) setSelectedGroup(null);
            else setSelectedGroup({ name: groupName, teams });
          }
        }}
        id={`group-card-${groupName}`}
        onClick={() => {
          if (selectedGroup?.name === groupName) setSelectedGroup(null);
          else setSelectedGroup({ name: groupName, teams });
        }}
      >
        <div className="flex justify-between items-center mb-2.5">
          <h3 className="album-sheet-title mb-0 text-left">Grupo {groupName}</h3>
          <div className="flex gap-2 text-[0.75em] font-bold text-muted pr-1.5">
            <span className="is-diff w-5 text-center">DG</span>
            <span className="is-extra w-4 text-center">GF</span>
            <span className="is-extra w-4.5 text-center">FP</span>
            <span className="w-6 text-center">Pts</span>
          </div>
        </div>

        {teamsWithStats.map((team, idx) => {
          let posColor = 'inherit';
          let borderLeftStyle = 'none';
          if (idx === 0) {
            posColor = 'var(--champion-gold)';
            borderLeftStyle = '3px solid var(--champion-gold)';
          } else if (idx === 1) {
            posColor = 'var(--text-muted)';
            borderLeftStyle = '3px solid var(--text-muted)';
          } else if (idx === 2) {
            posColor = 'var(--champion-gold)';
            borderLeftStyle = '3px solid var(--champion-gold)';
          }

          let statusDot = null;
          if (isMathematicallyQualified(team.stats.status)) {
            statusDot = (
              <InkStamp tone="ink" size="sm" label="Clasificado matemáticamente" className="ml-1">
                Clas.
              </InkStamp>
            );
          } else if (isMathematicallyEliminated(team.stats.status)) {
            statusDot = (
              <InkStamp size="sm" label="Eliminado matemáticamente" className="ml-1">
                Elim.
              </InkStamp>
            );
          }

          return (
            <div
              className={`flex items-center py-1.5 px-2 mb-1 ${idx < 2 ? 'bg-[rgb(var(--ink-rgb)/0.04)] bg-none' : 'bg-transparent bg-none'}`}
              key={team.name}
              style={{ borderLeft: borderLeftStyle, borderRadius: '0 6px 6px 0' }}
            >
              <span className="w-4.5 font-bold text-[0.85em] shrink-0" style={{ color: posColor }}>
                {idx + 1}
              </span>
              <Flag team={team.name} />
              <span className="group-team grow min-w-0 mx-2 flex items-center">
                <span className="truncate">{normalizeCountryName(team.name)}</span>
                {statusDot}
              </span>
              <div className="flex shrink-0 gap-2 text-[0.85em] items-center">
                <span className="is-diff w-5 text-center text-muted">
                  {team.stats.diff > 0 ? `+${team.stats.diff}` : team.stats.diff}
                </span>
                <span className="is-extra w-4 text-center text-muted">{team.stats.gls}</span>
                <span
                  className="is-extra w-4.5 text-center text-muted"
                  title={`Fair Play: ${team.stats.fp || 0}`}
                >
                  {team.stats.fp || 0}
                </span>
                <span className="font-bold bg-[rgb(var(--ink-rgb)/0.08)] bg-none py-0.5 px-1.5 rounded-[4px] text-main w-6 text-center">
                  {team.stats.pts}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <section id="view-home" className="view-section block">
      <h1 className="sr-only">Grupos</h1>
      {/* Pestañas y paneles de móvil (sólo en modo grupos) */}
      <Tabs
        className="hide-on-desktop mx-auto mt-0 mb-5 max-w-105"
        aria-label="Paneles de la fase de grupos"
        fill
        items={[
          { id: 'groups', label: 'Grupos' },
          { id: 'thirds', label: 'Terceros' },
          { id: 'live', label: 'Partidos' },
          ...(pichichi ? [{ id: 'scorers' as const, label: 'Pichichi' }] : []),
        ]}
        value={activeMobilePanel}
        onChange={setActiveMobilePanel}
      />

      <div className="hide-on-desktop mb-5 flex flex-col items-center w-full">
        <div className={activeMobilePanel === 'thirds' ? '' : 'mobile-step-hidden'}>
          <BestThirdsPanel officialPoints={groupStandings} qualifying={format.bestThirds} />
        </div>
        <div className={activeMobilePanel === 'live' ? '' : 'mobile-step-hidden'}>
          <LiveMatchesPanel
            liveMatches={matchRadar?.live || []}
            matchRadar={matchRadar}
            maxNext={1}
          />
        </div>
        {pichichi && (
          <div className={activeMobilePanel === 'scorers' ? '' : 'mobile-step-hidden'}>
            <TopScorersPanel
              topScorers={topScorers}
              loading={topScorersLoading}
              error={topScorersError}
              onRetry={refreshTopScorers}
            />
          </div>
        )}
      </div>

      {/* Paneles desktop (siempre visibles, solo en groups) */}
      <div className="hide-on-mobile flex flex-wrap justify-center items-start mb-5 w-full gap-5">
        <div className="flex-1 min-w-[min(100%,_380px)] flex justify-center items-start">
          <BestThirdsPanel officialPoints={groupStandings} qualifying={format.bestThirds} />
        </div>
        <div className="flex-1 min-w-[min(100%,_350px)] max-w-150 flex flex-col items-center">
          <LiveMatchesPanel
            liveMatches={matchRadar?.live || []}
            matchRadar={matchRadar}
            maxNext={1}
          />
        </div>
        {pichichi && (
          <div className="pichichi-mobile-center flex-1 min-w-[min(100%,_380px)] flex justify-center items-start">
            <TopScorersPanel
              topScorers={topScorers}
              loading={topScorersLoading}
              error={topScorersError}
              onRetry={refreshTopScorers}
            />
          </div>
        )}
      </div>

      <div
        id="home-standings-grid"
        className={`groups-grid ${activeMobilePanel === 'groups' ? '' : 'mobile-step-hidden'}`}
      >
        {Object.keys(groupOdds).map((groupName) => renderGroup(groupName, groupOdds[groupName]))}
      </div>
      <GroupMatchesModal
        selectedGroup={selectedGroup}
        allGames={allGames}
        onClose={() => setSelectedGroup(null)}
      />
    </section>
  );
}

export default Home;
