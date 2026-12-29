import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  useSession,
} from '../../context/leagueData';
import { BRACKET_KINDS, MATCH_KINDS } from '../../context/leagueKind';
import { useBracketToFill } from '../../hooks/useBracketToFill';
import { closingLine, nextLockText, untilNextLook, useCustomLock } from '../../hooks/useCustomLock';
import { useLeagueHomeData } from '../../hooks/useLeagueHomeData';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';
import { useMatchVoters } from '../../hooks/useMatchVoters';
import { useRoundParticipants } from '../../hooks/useRoundParticipants';
import { myLeagueSummariesQuery } from '../../services/queries';
import type { Match, MatchVoters } from '../../types/api';
import { isLiveMatch } from '../../utils/homeMatches';
import { rankByTotal, rankedCount } from '../../utils/leaderboardRank';
import { finishedLabel } from '../../utils/matchday';
import { TO_PENDING } from '../../utils/toPending';
import LeagueHero from '../league/LeagueHero';
import LeagueParticipantsDialog from '../league/LeagueParticipantsDialog';
import ParticipantsPill from '../league/ParticipantsPill';
import MatchVotersModal from '../voters/MatchVotersModal';
import DashboardSkeleton from './dashboard/DashboardSkeleton';
import MatchesPanel from './dashboard/MatchesPanel';
import RankingPanel from './dashboard/RankingPanel';
import StandingsPanel from './dashboard/StandingsPanel';
import StatusBar from './dashboard/StatusBar';
import { useDesktop } from './dashboard/useDesktop';
import InviteFriendsCard from './InviteFriendsCard';

const RANKING_SIZE = 5;
/** Filas de ranking y de tabla en escritorio: un número fijo, no lo que quepa en la pantalla. */
const DESKTOP_ROWS = 8;

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * Portada de cualquier liga: cabecera con participantes y reglas, los partidos que tocan, el top del
 * ranking y una tabla corta de equipos. Los formatos solo cambian los datos (useLeagueHomeData).
 * `afterHero` va justo bajo el título de la liga: el cierre de una liga terminada.
 */
export default function LeagueHomeDashboard({ afterHero }: { afterHero?: ReactNode }) {
  const { activeGroupId, userId, isAuthenticated, isDemoMode } = useSession();
  const {
    activeGroupName,
    activeCompetitionName,
    activeGroupPoolFormat,
    leagueKind,
    activeGroupWinnerOnly,
    activeGroupSeasonPhases,
    activeGroupIsLocked,
    activeGroupLockDate,
    userGroups,
  } = useActiveLeague();
  const { loading: loadingOfficialData, matchesError, retryMatches } = useLeagueMatches();
  const { leaderboardData, loadingLeaderboard, leaderboardError, retryLeaderboard } =
    useLeagueRanking();
  const { data: summaries, isLoading: loadingSummaries } = useQuery({
    ...myLeagueSummariesQuery(isAuthenticated),
    // Al llegar el próximo cierre cambian lo que falta y la hora del siguiente.
    refetchInterval: ({ state }) => {
      const at = state.data?.find((s) => String(s.groupId) === String(activeGroupId))?.nextLockAt;
      return at ? untilNextLook(at) : false;
    },
  });
  const { subtitle, matches, standings, loading: loadingHomeData } = useLeagueHomeData();
  const summary = summaries?.find((s) => s.groupId.toString() === activeGroupId?.toString());
  // Solo se cuenta partido a partido: un cuadro sin rellenar no deja nada pendiente que contar.
  const countsMatches =
    leagueKind === 'season'
      ? activeGroupSeasonPhases.includes('MATCHDAYS')
      : MATCH_KINDS[leagueKind];
  const bracketToFill = useBracketToFill();
  const unfilled = bracketToFill && !countsMatches;
  // Cuadros: su cierre no se ve en los partidos si es otra hora (fecha fija o margen).
  const closesOnce =
    BRACKET_KINDS[leagueKind] && !countsMatches && leagueKind !== 'season' && !isDemoMode;
  const lock = useCustomLock(closesOnce ? activeGroupId : null).state;
  // En un torneo propio con fecha fija los grupos se cierran antes: ahí la hora de la liga no vale.
  const lockDate = closesOnce && leagueKind !== 'customBracket' ? activeGroupLockDate : null;
  const mine = useMyLeaguePrediction();
  // Las eliminatorias de una temporada completa se cierran por su cuenta.
  const seasonKnockouts =
    leagueKind === 'season' && activeGroupSeasonPhases.includes('KNOCKOUTS') && !isDemoMode;
  const knockoutLockAt = useCustomLock(seasonKnockouts ? activeGroupId : null).state?.nextLockAt;
  // Por jornadas: lo primero que se cierra de lo que aún puede poner o cambiar.
  const [nextLockAt] = [summary?.nextLockAt, knockoutLockAt]
    .filter((at) => at != null)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const closesAt = closesOnce ? (lock ? lock.nextLockAt : lockDate) : nextLockAt;
  const shownInMatches = matches.items.some(
    (match) => match.date && Date.parse(match.date) === Date.parse(closesAt ?? ''),
  );
  const closes =
    activeGroupIsLocked || shownInMatches
      ? null
      : closesOnce
        ? nextLockText(lock, mine, lockDate, leagueKind === 'customBracket')
        : nextLockAt
          ? closingLine('Próximo cierre', nextLockAt)
          : null;
  const settling = loadingOfficialData || loadingLeaderboard || loadingHomeData || loadingSummaries;
  const navigate = useNavigate();
  const desktop = useDesktop();
  const [showParticipants, setShowParticipants] = useState(false);
  const [votersMatch, setVotersMatch] = useState<Match | null>(null);

  const participantCount = leaderboardData.length;
  const activeGroup = userGroups.find((g) => g.id.toString() === activeGroupId?.toString());
  // Con cuota, el resumen cuenta solo a quien ha pagado; el ranking trae a todos los miembros.
  const alone = (activeGroup?.entryFee ? participantCount : summary?.participants) === 1;
  // El código solo lo tiene quien la creó: el inicio le invita al grupo antes que nada, salvo ya terminada.
  const inviteCode =
    !isDemoMode && alone && summary && !summary.finished ? activeGroup?.joinCode : null;

  const matchIds = matches.items.map((match) => match.id).filter(Boolean);
  // El servidor solo devuelve los partidos ya cerrados: los abiertos siguen ocultos. En las ligas de
  // cuadro cada uno aparece bajo el equipo que pasa en su pronóstico, sin empate.
  const voters = useMatchVoters(
    activeGroupId,
    matchIds,
    matches.items.filter((m) => m.finished || isLiveMatch(m)).map((m) => m.id),
  );
  // Quién ya ha hecho su predicción en la jornada: solo las ligas por jornadas y solo el quién.
  const participants = useRoundParticipants(
    activeGroupId,
    matchIds,
    isAuthenticated && MATCH_KINDS[leagueKind],
  );
  // Las jornadas de una temporada completa llevan empate, como las de una liga por jornadas.
  const drawVotes = activeGroupPoolFormat === 'MATCH_DAY' || activeGroupPoolFormat === 'SEASON';
  const twoWayVoters = !drawVotes || activeGroupWinnerOnly;

  // La competición solo se muestra si aporta información nueva respecto al nombre de la liga.
  const showCompetition =
    Boolean(activeCompetitionName) && !sameText(activeCompetitionName, activeGroupName);
  const tableLimit =
    standings?.previewLimit === undefined
      ? standings?.rows.length
      : desktop
        ? DESKTOP_ROWS
        : standings.previewLimit;
  // Puesto de cada uno con el criterio de la clasificación completa: los empatados lo comparten y
  // quien tiene la cuota pendiente no tiene puesto ni cuenta.
  const ranks = rankByTotal(leaderboardData);
  // Tu fila se busca por cuenta, no por nombre: dos participantes pueden llamarse igual.
  const me = leaderboardData.find(
    (p) => userId != null && p.userId?.toString() === userId.toString(),
  );
  // Superviviente: a quien ya ha caído no le queda nada que elegir.
  const pending = me?.eliminated ? 0 : (summary?.pendingPredictions ?? 0);
  const openRanking = () => void navigate('/ranking');
  const openPredictions = () =>
    void navigate(matches.pendingTo ?? matches.to, { state: TO_PENDING });

  return (
    <section className="view-section active max-w-270 my-0 mx-auto pt-1 pb-6 px-0">
      <VotersModal
        match={votersMatch}
        voters={votersMatch ? voters.get(votersMatch.id) : undefined}
        twoWay={twoWayVoters}
        onClose={() => setVotersMatch(null)}
      />
      {showParticipants && activeGroupId && (
        <LeagueParticipantsDialog
          groupId={activeGroupId}
          groupName={activeGroupName || 'Mi Porra'}
          onClose={() => setShowParticipants(false)}
        />
      )}
      {/* Una sola línea: la competición, cuántos juegan y, al fondo, las reglas. */}
      <LeagueHero fallbackName="Mi Porra">
        {showCompetition && <span className="home-hero-pill">{activeCompetitionName}</span>}
        {participantCount > 0 && activeGroupId ? (
          <ParticipantsPill
            count={participantCount}
            noun={['participante', 'participantes']}
            onOpen={() => setShowParticipants(true)}
          />
        ) : (
          <span className="home-hero-pill muted">{subtitle}</span>
        )}
      </LeagueHero>
      {afterHero}
      {!settling && inviteCode && (
        <InviteFriendsCard name={activeGroupName || 'Mi Porra'} joinCode={inviteCode} />
      )}

      {settling ? (
        <DashboardSkeleton />
      ) : (
        <>
          {(me || pending > 0 || unfilled) && (
            <StatusBar
              me={me}
              rank={me && ranks.get(me)}
              rankedTotal={rankedCount(leaderboardData)}
              feeNote={activeGroup?.entryFeeNote}
              closes={closes}
              pending={pending}
              completed={
                countsMatches &&
                matches.items.length > 0 &&
                summary !== undefined &&
                summary.completed !== false
              }
              onFill={unfilled ? () => void navigate('/prediction') : undefined}
              onRanking={openRanking}
              onPredict={openPredictions}
            />
          )}

          <div className="home-dashboard-grid content-in">
            <MatchesPanel
              groupId={String(activeGroupId)}
              matches={matches}
              byRounds={MATCH_KINDS[leagueKind]}
              voters={voters}
              participants={participants}
              twoWay={twoWayVoters}
              onShowVoters={setVotersMatch}
              failed={matchesError}
              onRetry={retryMatches}
            />

            <div className="home-dashboard-sidebar">
              <RankingPanel
                participants={leaderboardData}
                ranks={ranks}
                me={me}
                limit={desktop ? DESKTOP_ROWS : RANKING_SIZE}
                pending={pending}
                onSeeAll={openRanking}
                onPredict={openPredictions}
                failed={leaderboardError}
                onRetry={retryLeaderboard}
              />
              {standings && standings.rows.length > 0 && (
                <StandingsPanel
                  standings={standings}
                  limit={tableLimit ?? 0}
                  onSeeAll={() => navigate(standings.to)}
                />
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Quién ha elegido cada opción del partido abierto; sin partido, cerrado. */
function VotersModal({
  match,
  voters,
  twoWay,
  onClose,
}: {
  match: Match | null;
  voters?: MatchVoters;
  twoWay: boolean;
  onClose: () => void;
}) {
  const live = Boolean(match && isLiveMatch(match));
  const status = match?.finished
    ? finishedLabel(match.displayClock)
    : live
      ? match?.displayClock || 'En directo'
      : undefined;
  return (
    <MatchVotersModal
      voters={voters ?? null}
      homeTeam={match?.home || 'Local'}
      awayTeam={match?.away || 'Visitante'}
      homeLogo={match?.homeLogo || match?.homeTeamLogo}
      awayLogo={match?.awayLogo || match?.awayTeamLogo}
      // El «marcador» de una pelea de la UFC solo dice quién ganó.
      homeScore={match?.fight ? null : match?.home_score}
      awayScore={match?.fight ? null : match?.away_score}
      live={live}
      status={status}
      twoWay={twoWay}
      onClose={onClose}
    />
  );
}
