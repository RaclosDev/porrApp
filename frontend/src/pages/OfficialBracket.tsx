import PaperLoading from '../components/PaperLoading';
import { tieNote } from '../utils/matchday';
import { isLiveMatch } from '../utils/homeMatches';
import LeagueLoadState from '../components/LeagueLoadState';
import { useState, useMemo, type CSSProperties, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import {
  useActiveLeague,
  useLeagueMatches,
  useMatchRadar,
  useTournamentData,
  useSession,
} from '../context/leagueData';
import BracketCanvas, { TeamSlot, KNOCKOUT_ROUND_LABELS } from '../components/BracketCanvas';
import BracketTeamStatus from '../components/BracketTeamStatus';
import {
  buildBracketData,
  isMatchInRound,
  matchTeamNames,
  matchWinner,
  nextKnockoutMatch,
  slotName,
  type BracketSlot,
} from '../utils/bracketBuilder';
import type { CanvasMatch, OfficialSlotContext } from '../components/BracketCanvas';

import OfficialGroupsView from '../components/Home/OfficialGroupsView';
import OfficialBracketTabs from '../components/official/OfficialBracketTabs';
import FeaturedMatchBanner from '../components/official/FeaturedMatchBanner';
import BracketInfoPanel from '../components/official/BracketInfoPanel';
import OfficialMobileCenter from '../components/official/OfficialMobileCenter';
import CustomTournamentHome from './CustomTournamentHome';
import OfficialTournamentHome from './OfficialTournamentHome';
import KnockoutDrawResults from './KnockoutDrawResults';
import SeasonResults from './SeasonResults';
import { NoLeagueState, UnsupportedLeagueState } from '../components/NoLeagueState';
import type { LeagueKind } from '../context/leagueKind';
import { WORLD_CUP_2026_FORMAT } from '../utils/firstKnockoutRound';
import AnimatedNumber from '../components/AnimatedNumber';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { useKeptChoice } from '../hooks/useKeptChoice';

/** «Resultados»: el cuadro o los cruces reales de cada clase de liga. */
function OfficialBracket() {
  const { leagueKind, groupError } = useActiveLeague();
  const views: Record<LeagueKind, ReactNode> = {
    loading: <LeagueLoadState />,
    error: <LeagueLoadState error={groupError} />,
    none: <NoLeagueState title="Resultados" what="los resultados" />,
    unknown: <UnsupportedLeagueState />,
    // Liga de juegos de mesa: no hay predicciones; su inicio es el marcador.
    scoreboard: <Navigate to="/" replace />,
    tournament: <Navigate to="/" replace />,
    poker: <Navigate to="/" replace />,
    groupStage: <GroupStageOfficialBracket />,
    customBracket: <CustomTournamentHome />,
    ownBracket: <OfficialTournamentHome />,
    knockoutDraw: <KnockoutDrawResults />,
    season: <SeasonResults />,
    matchday: <Navigate to="/tabla" replace />,
    fightCard: <Navigate to="/tabla" replace />,
    tennisDraw: <Navigate to="/tabla" replace />,
    // Fórmula 1: los resultados de cada Gran Premio están en el inicio.
    grandPrix: <Navigate to="/" replace />,
  };
  return views[leagueKind];
}

/** Cuadro oficial del Mundial: los cruces reales, con los terceros resueltos en vivo. */
function GroupStageOfficialBracket() {
  const { allGames } = useLeagueMatches();
  const { matchRadar } = useMatchRadar();
  const {
    groupStandings,
    groupOdds,
    pichichi,
    topScorers,
    topScorersLoading,
    topScorersError,
    refreshTopScorers,
    format = WORLD_CUP_2026_FORMAT,
  } = useTournamentData();

  const [activePanel, setActivePanel] = useState<'live' | 'scorers' | null>(null);
  const { activeGroupId } = useSession();
  const [chosenTab, setActiveTab] = useKeptChoice('vista', activeGroupId);
  const activeTab = chosenTab === 'grupos' ? 'grupos' : 'cuadro';
  // Cuadro / Grupos: la vista entra por el lado hacia el que se cambia.
  const tabSlide = useSlideDirection(activeTab === 'cuadro' ? 0 : 1);

  const part = useMemo(
    () => buildBracketData(groupStandings, groupOdds, allGames, format),
    [groupStandings, groupOdds, allGames, format],
  );

  const featuredMatch = useMemo(() => nextKnockoutMatch(allGames), [allGames]);

  const { leftRounds, rightRounds } = useMemo(() => {
    const toMatches = (arr: BracketSlot[][] | undefined): CanvasMatch<BracketSlot>[] =>
      (arr || []).map((m) => ({ home: m?.[0] || null, away: m?.[1] || null }));

    // La ronda que el torneo no juega llega vacía y el lienzo la omite.
    return {
      leftRounds: [
        toMatches(part.r32?.slice(0, 8)),
        toMatches(part.r16?.slice(0, 4)),
        toMatches(part.qf?.slice(0, 2)),
        toMatches(part.sf?.slice(0, 1)),
      ],
      rightRounds: [
        toMatches(part.r32?.slice(8, 16)),
        toMatches(part.r16?.slice(4, 8)),
        toMatches(part.qf?.slice(2, 4)),
        toMatches(part.sf?.slice(1, 2)),
      ],
    };
  }, [part]);

  if (!part) {
    return <PaperLoading label="Cargando cuadro oficial" />;
  }

  const renderSlot = (teamOrObj: BracketSlot | undefined, context?: OfficialSlotContext) => {
    const isObj = typeof teamOrObj === 'object' && teamOrObj !== null;
    const name = slotName(teamOrObj);
    const isProv = isObj ? teamOrObj.isProvisional : false;

    // Va ganando un partido en juego: como «Por definir», aún no es definitivo.
    const style: CSSProperties = isProv ? { fontStyle: 'italic', opacity: 0.6 } : {};

    let scoreContent: ReactNode = null;
    let outcomeClass = '';
    let oppName: string | null = null;
    if (context && name && !name.includes('º') && name !== 'Por definir') {
      const { side, roundIndex, matchIndex, isHome } = context;
      let opponent = null;
      if (side === 'left') {
        opponent = isHome
          ? leftRounds[roundIndex][matchIndex]?.away
          : leftRounds[roundIndex][matchIndex]?.home;
      } else if (side === 'right') {
        opponent = isHome
          ? rightRounds[roundIndex][matchIndex]?.away
          : rightRounds[roundIndex][matchIndex]?.home;
      } else if (side === 'center') {
        if (roundIndex === 'final') opponent = isHome ? part.final?.[1] : part.final?.[0];
        else if (roundIndex === 'thirdPlaceMatch')
          opponent = isHome ? part.thirdPlaceMatch?.[1] : part.thirdPlaceMatch?.[0];
      }

      oppName = slotName(opponent);

      const m = (allGames || []).find((g) => {
        if (!g) return false;
        if (!isMatchInRound(g, context?.roundIndex)) return false;
        if (oppName && !oppName.includes('º') && oppName !== 'Por definir') {
          if (
            (matchTeamNames(g.home, name) && matchTeamNames(g.away, oppName)) ||
            (matchTeamNames(g.home, oppName) && matchTeamNames(g.away, name))
          ) {
            return true;
          }
        }
        if (roundIndex === 'final') {
          return matchTeamNames(g.home, name) || matchTeamNames(g.away, name);
        }
        if (roundIndex === 'thirdPlaceMatch') {
          return matchTeamNames(g.home, name) || matchTeamNames(g.away, name);
        }
        return false;
      });

      if (m && m.home_score != null && m.away_score != null) {
        const isHomeInMatch = matchTeamNames(m.home, name);
        const score = isHomeInMatch ? m.home_score : m.away_score;

        // Quien va ganando un partido en juego aún no ha pasado.
        const winner = m.finished ? matchWinner(m) : null;
        const isWinner = matchTeamNames(winner, name);
        const decided = Boolean(winner);
        // Cómo se decidió, una vez por cruce y sobre la línea que separa a los dos: no quita sitio al nombre.
        const note = decided && isHome && tieNote(m.displayClock);
        if (decided) outcomeClass = isWinner ? 'is-won' : 'is-out';
        scoreContent = (
          <>
            {decided && <BracketTeamStatus outcome={isWinner ? 'qualified' : 'eliminated'} />}
            <span className="team-slot-score">
              <AnimatedNumber value={score} />
            </span>
            {note && <small className="team-slot-note">{note}</small>}
          </>
        );
      }
    }

    let isFeatured = false;
    let isLive = false;
    if (featuredMatch && name && !name.includes('º') && name !== 'Por definir' && name !== '???') {
      if (isMatchInRound(featuredMatch, context?.roundIndex)) {
        if (featuredMatch.home === name || featuredMatch.away === name) {
          isFeatured = true;
          isLive = isLiveMatch(featuredMatch);
        }
      }
    }

    const classes = [
      outcomeClass,
      isFeatured ? (isLive ? 'is-featured is-live' : 'is-featured') : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <TeamSlot name={name} slotStyle={style} rightContent={scoreContent} className={classes} />
    );
  };

  const hiddenRounds = {
    0: false,
    1: false,
    2: false,
    3: false,
  };

  const getName = slotName;
  const getIsProv = (t: BracketSlot | undefined) =>
    typeof t === 'object' && t ? t.isProvisional : false;

  return (
    <section className="view-section block pt-0 relative">
      <h1 className="sr-only">Resultados</h1>
      <OfficialBracketTabs
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activePanel={activePanel}
        setActivePanel={setActivePanel}
        activeGroupPichichi={pichichi}
        showMatches={!allGames.length || allGames.some((match) => !match.finished)}
      />

      {activeTab === 'grupos' ? (
        <div key="grupos" className={tabSlide}>
          <OfficialGroupsView />
        </div>
      ) : (
        <div key="cuadro" className={tabSlide}>
          {featuredMatch && <FeaturedMatchBanner featuredMatch={featuredMatch} />}

          <div className="pt-2.5">
            <BracketCanvas
              roundLabels={KNOCKOUT_ROUND_LABELS}
              leftRounds={leftRounds}
              rightRounds={rightRounds}
              renderSlot={renderSlot}
              hiddenRounds={hiddenRounds}
              renderFinal={(expandedThirdPlace) => (
                <OfficialMobileCenter
                  expandedThirdPlace={expandedThirdPlace}
                  part={part}
                  getName={getName}
                  getIsProv={getIsProv}
                  renderSlot={renderSlot}
                />
              )}
            />
          </div>
        </div>
      )}

      {activePanel && (
        <BracketInfoPanel
          activePanel={activePanel}
          setActivePanel={setActivePanel}
          matchRadar={matchRadar}
          topScorers={topScorers}
          topScorersLoading={topScorersLoading}
          topScorersError={topScorersError}
          refreshTopScorers={refreshTopScorers}
        />
      )}
    </section>
  );
}

export default OfficialBracket;
