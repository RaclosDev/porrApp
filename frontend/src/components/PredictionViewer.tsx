import { useState, useEffect, useMemo, useCallback, useRef, type ReactNode } from 'react';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  usePredictionViewer,
  useTournamentData,
} from '../context/leagueData';
import type { LeagueKind } from '../context/leagueKind';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { usePredictionViewerData, type RoundRef } from '../hooks/usePredictionViewerData';
import { PredictionSkeleton } from './Skeleton';
import ViewerHeader from './prediction/ViewerHeader';
import ViewerTabs from './prediction/ViewerTabs';
import GroupsView from './prediction/GroupsView';
import ThirdsView from './prediction/ThirdsView';
import BracketView from './prediction/BracketView';
import { WORLD_CUP_2026_FORMAT } from '../utils/firstKnockoutRound';
import GroupTeamRow from './prediction/GroupTeamRow';
import RoundFooter from './prediction/RoundFooter';
import ViewerSlot from './prediction/ViewerSlot';
import { ViewerMessage, ViewerModal } from './prediction/ViewerFrame';
import type { ViewerTab } from './prediction/viewerTypes';
import { nextKnockoutMatch } from '../utils/bracketBuilder';
import { advancingThirds, thirdPlacedTeams } from '../utils/predictionViewer';
import { featuredSlot, groupTeamPoints } from '../utils/viewerScoring';
import { isMathematicallyQualified } from '../utils/groupStatus';
import CustomPredictionViewer from './CustomPredictionViewer';
import { useMyLeaguePrediction } from '../hooks/useLeaguePredictions';
import { useSlideDirection } from '../hooks/useSlideDirection';

interface PredictionViewerProps {
  /** Se pinta dentro de la página en vez de como modal. */
  inline?: boolean;
  predictionId?: string | number | null;
  onEdit?: (() => void) | null;
  onClose?: (() => void) | null;
}

/** Cuadro de eliminatorias sin columnas ocultas. */
const HIDDEN_ROUNDS = { 0: false, 1: false, 2: false, 3: false };

/**
 * Visor de la porra de un usuario, como modal o dentro de la página: fase de grupos, mejores
 * terceros y cuadro de eliminatorias con los puntos obtenidos.
 */
function PredictionViewer(props: PredictionViewerProps) {
  const { viewerPredictionId, setViewerPredictionId } = usePredictionViewer();
  const { leagueKind } = useActiveLeague();
  const id = props.predictionId || viewerPredictionId;
  const ownBracket = id ? (
    <CustomPredictionViewer
      predictionId={id}
      onClose={props.onClose || (() => setViewerPredictionId(null))}
    />
  ) : null;
  // Solo las ligas de cuadro tienen visor; las demás no enseñan ninguno.
  const viewers: Record<LeagueKind, ReactNode> = {
    groupStage: <GroupStagePredictionViewer {...props} />,
    customBracket: ownBracket,
    ownBracket,
    knockoutDraw: ownBracket,
    season: ownBracket,
    matchday: null,
    fightCard: null,
    tennisDraw: null,
    grandPrix: null,
    loading: null,
    error: null,
    none: null,
    unknown: null,
    scoreboard: null,
    poker: null,
    tournament: null,
  };
  return viewers[leagueKind];
}

function GroupStagePredictionViewer({
  inline = false,
  predictionId = null,
  onEdit = null,
  onClose = null,
}: PredictionViewerProps) {
  const { viewerPredictionId, setViewerPredictionId } = usePredictionViewer();
  const { activeGroupPoolFormat } = useActiveLeague();
  const { allGames } = useLeagueMatches();
  const { participantsHashes, leaderboardData } = useLeagueRanking();
  // Sin forma del servidor, la del Mundial: la de todos los cuadros anteriores.
  const {
    groupStandings: officialPoints,
    groupOdds,
    tournamentId,
    format = WORLD_CUP_2026_FORMAT,
  } = useTournamentData();
  const effectivePredictionId = predictionId || viewerPredictionId;
  const mine = useMyLeaguePrediction();
  const handleClose = useCallback(
    () => (onClose ? onClose() : setViewerPredictionId(null)),
    [onClose, setViewerPredictionId],
  );

  const initialPart = useMemo(() => {
    if (!effectivePredictionId) return null;
    // La propia, de «mis predicciones»: es la que se vuelve a pedir si se guarda desde otro dispositivo.
    const match = [mine, ...(participantsHashes || [])].find(
      (h) => String(h?.key ?? '') === String(effectivePredictionId),
    );
    return match?.data || null;
  }, [effectivePredictionId, participantsHashes, mine]);

  const {
    part,
    loading,
    error,
    points,
    initialSection,
    leftRounds,
    rightRounds,
    getSlotDetails,
    getRoundFooterTotal,
    getCenterPointsTotal,
    getGroupTeamData,
  } = usePredictionViewerData(
    effectivePredictionId,
    officialPoints,
    leaderboardData,
    groupOdds,
    allGames,
    initialPart,
    tournamentId,
    format,
  );

  const [activeTab, setActiveTab] = useState<ViewerTab>(() =>
    initialSection === 'knockout' ? 'bracket' : 'groups',
  );

  // La sección entra por el lado hacia el que se cambia de pestaña (T09).
  const tabSlide = useSlideDirection(['groups', 'thirds', 'bracket'].indexOf(activeTab));

  const featuredMatch = useMemo(() => nextKnockoutMatch(allGames), [allGames]);

  // Las cuatro variantes del modal comparten el mismo contenedor raíz, así que el ref no cambia.
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, {
    active: Boolean(effectivePredictionId) && !inline,
    onEscape: handleClose,
  });

  // Abre la sección que tiene más sentido según la fase del torneo.
  useEffect(() => {
    if (initialSection === 'knockout') {
      setActiveTab('bracket');
    } else if (initialSection === 'groups') {
      setActiveTab('groups');
    }
  }, [initialSection, effectivePredictionId]);

  const thirds = useMemo(() => advancingThirds(part, groupOdds, format), [part, groupOdds, format]);
  const allThirdTeams = useMemo(() => thirdPlacedTeams(part), [part]);

  if (!effectivePredictionId) return null;

  if (error) {
    return (
      <ViewerMessage
        inline={inline}
        dialogRef={dialogRef}
        onClose={handleClose}
        kind="error"
        message={error}
      />
    );
  }

  if (loading) {
    if (inline) return <PredictionSkeleton />;
    return (
      <ViewerModal
        dialogRef={dialogRef}
        onClose={handleClose}
        className="modal-content paper-panel album-sheet w-[95vw] max-w-150 py-7 px-6"
      >
        <PredictionSkeleton compact />
        <button onClick={handleClose} className="glass-btn mt-2 w-full">
          Cancelar
        </button>
      </ViewerModal>
    );
  }

  if (!part) {
    return (
      <ViewerMessage inline={inline} dialogRef={dialogRef} onClose={handleClose} kind="notFound" />
    );
  }

  const renderSlot = (
    name: string | null | undefined,
    { roundIndex }: { roundIndex: RoundRef },
  ) => (
    <ViewerSlot
      name={name}
      details={getSlotDetails(name, roundIndex)}
      featured={featuredSlot(featuredMatch, name, roundIndex)}
    />
  );

  const renderGroupTeam = (
    groupName: string,
    teamName: string,
    expectedPos: number,
    defaultColor: string,
    medal: string,
  ) => {
    const { color, status } = getGroupTeamData(groupName, teamName, expectedPos);
    return (
      <GroupTeamRow
        teamName={teamName}
        color={color === 'inherit' ? defaultColor : color}
        medal={medal}
        qualified={isMathematicallyQualified(status)}
        points={groupTeamPoints(points, groupName, teamName)}
      />
    );
  };

  const champName = part.champion ?? null;
  const thirdWinnerName = part.thirdPlaceWinner ?? null;
  const [finalHome = null, finalAway = null] = part.final ?? [];
  const [thirdHome = null, thirdAway = null] = part.thirdPlaceMatch ?? [];
  // En «Solo eliminatorias» no se predicen: los que trae `part` están deducidos de los dieciseisavos.
  const hasGroups =
    activeGroupPoolFormat !== 'KNOCKOUTS_ONLY' &&
    Boolean(part.groups && Object.keys(part.groups).length > 0);

  const showBracket = !hasGroups || activeTab === 'bracket';

  const content = (
    <div id="points-breakdown-body">
      <div className={showBracket ? 'viewer-bracket-heading paper-panel album-sheet' : undefined}>
        <ViewerHeader
          handleClose={handleClose}
          inline={inline}
          onEdit={onEdit}
          part={part}
          points={points}
        />

        {hasGroups && <ViewerTabs activeTab={activeTab} setActiveTab={setActiveTab} />}
      </div>

      <div key={activeTab} className={`flex flex-col ${tabSlide}`}>
        {hasGroups && activeTab === 'groups' && (
          <GroupsView part={part} points={points} renderGroupTeam={renderGroupTeam} />
        )}

        {hasGroups && activeTab === 'thirds' && (
          <ThirdsView
            advancingThirds={thirds}
            allThirdTeams={allThirdTeams}
            getGroupTeamData={getGroupTeamData}
          />
        )}

        {(!hasGroups || activeTab === 'bracket') && (
          <BracketView
            champName={champName}
            thirdWinnerName={thirdWinnerName}
            finalHome={finalHome}
            finalAway={finalAway}
            thirdHome={thirdHome}
            thirdAway={thirdAway}
            thirdPlaceMatch={format.thirdPlaceMatch}
            getCenterPointsTotal={getCenterPointsTotal}
            hiddenRounds={HIDDEN_ROUNDS}
            leftRounds={leftRounds}
            rightRounds={rightRounds}
            renderRoundFooter={(roundIndex, side) => (
              <RoundFooter total={getRoundFooterTotal(roundIndex, side)} />
            )}
            renderSlot={renderSlot}
          />
        )}
      </div>
    </div>
  );

  if (inline) {
    return (
      <div
        className={`prediction-viewer-inline ${showBracket ? 'viewer-with-bracket' : 'paper-panel album-sheet'} w-full max-w-450 my-0 mx-auto`}
      >
        {content}
      </div>
    );
  }

  return (
    <ViewerModal
      dialogRef={dialogRef}
      onClose={handleClose}
      className={`modal-content ${showBracket ? 'viewer-with-bracket' : 'paper-panel album-sheet'} w-[98vw] max-w-475 text-left max-h-[95dvh] overflow-y-auto pt-[25px]`}
    >
      {content}
    </ViewerModal>
  );
}

export default PredictionViewer;
