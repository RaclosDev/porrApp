import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useActiveLeague, useSession } from '../context/leagueData';
import { fetchCustomTeams, fetchCustomMatches } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import { errorMessage } from '../utils/errors';
import {
  computeCustomGroupTables,
  computeCustomResultRounds,
  customMatchRadar,
  customMatchWinner,
  nextCustomBracketMatch,
  splitCustomRounds,
} from '../utils/customBracket';
import PaperLoading from '../components/PaperLoading';
import ResultBracket from '../components/official/ResultBracket';
import OfficialBracketTabs from '../components/official/OfficialBracketTabs';
import FeaturedMatchBanner from '../components/official/FeaturedMatchBanner';
import BracketInfoPanel from '../components/official/BracketInfoPanel';
import LiveMatchesPanel from '../components/Home/LiveMatchesPanel';
import GroupStandingsCard from '../components/Home/GroupStandingsCard';
import GroupMatchesModal, { type SelectedGroup } from '../components/GroupMatchesModal';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { keepRound, keptRound } from '../utils/keptRound';

/**
 * Portada de una competición personalizada con el aspecto del cuadro oficial: pestañas de cuadro y
 * grupos, el cuadro real con sus resultados y la clasificación de cada grupo.
 */
export default function CustomTournamentHome() {
  const { activeGroupId } = useSession();
  const { activeGroupName, activeCompetitionName } = useActiveLeague();
  const groupId = activeGroupId ? Number(activeGroupId) : null;
  const [params] = useSearchParams();
  // Lo elegido en la pestaña se guarda como la jornada: sigue al recargar y al volver atrás.
  const viewKey = `vista-${activeGroupId}`;
  const [chosenTab, setChosenTab] = useState<'cuadro' | 'grupos' | null>(() => {
    const view = keptRound(viewKey) ?? params.get('vista');
    return view === 'cuadro' || view === 'grupos' ? view : null;
  });
  const setActiveTab = (tab: 'cuadro' | 'grupos') => {
    setChosenTab(tab);
    keepRound(viewKey, tab);
  };
  const [activePanel, setActivePanel] = useState<'live' | 'scorers' | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<SelectedGroup | null>(null);
  const teamsQuery = useQuery({
    queryKey: queryKeys.customTeams(activeGroupId),
    queryFn: () => fetchCustomTeams(groupId!),
    enabled: groupId != null,
  });
  const matchesQuery = useQuery({
    queryKey: queryKeys.customMatches(activeGroupId),
    queryFn: () => fetchCustomMatches(groupId!),
    enabled: groupId != null,
  });

  const teams = useMemo(() => teamsQuery.data ?? [], [teamsQuery.data]);
  const matches = useMemo(() => matchesQuery.data ?? [], [matchesQuery.data]);
  const logos = useMemo(() => {
    const result: Record<string, string> = {};
    for (const match of matches) {
      if (match.homeLogo) result[match.home] = match.homeLogo;
      if (match.awayLogo) result[match.away] = match.awayLogo;
    }
    for (const team of teams) if (team.logoUrl) result[team.name] = team.logoUrl;
    return result;
  }, [teams, matches]);
  const groupTables = useMemo(() => computeCustomGroupTables(teams, matches), [teams, matches]);
  const resultRounds = useMemo(() => computeCustomResultRounds(matches), [matches]);
  const layout = useMemo(
    () => splitCustomRounds(resultRounds.map((round) => round.slots)),
    [resultRounds],
  );
  const radar = useMemo(() => customMatchRadar(matches), [matches]);
  const featuredMatch = useMemo(() => nextCustomBracketMatch(matches), [matches]);
  const featuredRound = resultRounds.find((round) =>
    round.slots.some((slot) => slot.match?.id === featuredMatch?.id),
  );
  const groupMatches = useMemo(() => matches.filter((match) => match.round === 'group'), [matches]);
  const groupRadar = useMemo(() => customMatchRadar(groupMatches), [groupMatches]);

  const loading = teamsQuery.isPending || matchesQuery.isPending;
  const loadError = teamsQuery.error ?? matchesQuery.error;
  const hasGroups = Object.keys(groupTables).length > 0;
  // Mientras se juegan los grupos y no hay cruces, lo que hay que ver son los grupos.
  const activeTab = chosenTab ?? (hasGroups && !layout.final ? 'grupos' : 'cuadro');
  // Cuadro / Grupos: la vista entra por el lado hacia el que se cambia.
  const tabSlide = useSlideDirection(activeTab === 'cuadro' ? 0 : 1);
  const groupRows = (group: string) =>
    (groupTables[group] ?? []).map((row) => ({
      name: row.team,
      rank: row.rank,
      logo: logos[row.team],
      diff: row.goalsFor - row.goalsAgainst,
      gls: row.goalsFor,
      pts: row.points,
    }));

  return (
    <section className="view-section active block pt-0 relative">
      <h1 className="sr-only">{activeCompetitionName || activeGroupName}</h1>
      <OfficialBracketTabs
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activePanel={activePanel}
        setActivePanel={setActivePanel}
        activeGroupPichichi={false}
        showGroups={hasGroups}
        showMatches={loading || Boolean(radar.next?.length)}
        label="Vista de la competición"
      />

      {loadError && (
        <p role="alert" className="paper-panel album-sheet p-4 text-[var(--miss)]">
          {errorMessage(loadError, 'No se pudo cargar la competición')}
        </p>
      )}
      {loading && <PaperLoading label="Cargando competición…" />}

      {!loading && !loadError && activeTab === 'grupos' && hasGroups && (
        <div key="grupos" className={`w-full ${tabSlide}`}>
          {Boolean(groupRadar.next?.length) && (
            <div className="flex justify-center mb-7.5 w-full">
              <LiveMatchesPanel
                liveMatches={[]}
                matchRadar={groupRadar}
                maxNext={1}
                showStats={false}
              />
            </div>
          )}
          <div id="home-standings-grid" className="groups-grid">
            {Object.keys(groupTables).map((group) => (
              <GroupStandingsCard
                key={group}
                groupName={group}
                rows={groupRows(group)}
                selected={selectedGroup?.name === group}
                onToggle={() =>
                  setSelectedGroup(
                    selectedGroup?.name === group ? null : { name: group, teams: groupRows(group) },
                  )
                }
              />
            ))}
          </div>
          <GroupMatchesModal
            selectedGroup={selectedGroup}
            allGames={groupMatches.filter((match) => match.groupName === selectedGroup?.name)}
            onClose={() => setSelectedGroup(null)}
            linkToStats={false}
          />
        </div>
      )}

      {!loading && !loadError && (activeTab === 'cuadro' || !hasGroups) && (
        <div key="cuadro" className={tabSlide}>
          {featuredMatch && (
            <FeaturedMatchBanner
              featuredMatch={featuredMatch}
              manualResults
              roundTitle={featuredRound?.title}
              groupId={activeGroupId}
              homeLogo={logos[featuredMatch.home]}
              awayLogo={logos[featuredMatch.away]}
            />
          )}

          {activePanel && (
            <div className="flex flex-col items-center mb-2.5 relative z-[50]">
              <BracketInfoPanel activePanel={activePanel} setActivePanel={setActivePanel}>
                <LiveMatchesPanel
                  liveMatches={[]}
                  matchRadar={radar}
                  maxNext={3}
                  showStats={false}
                />
              </BracketInfoPanel>
            </div>
          )}

          {layout.final ? (
            <ResultBracket
              layout={layout}
              logos={logos}
              featuredMatchId={featuredMatch?.id}
              winnerOf={customMatchWinner}
            />
          ) : (
            <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">
              Aún no hay cruces.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
