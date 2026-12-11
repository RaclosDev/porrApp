import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ScrollText, Settings } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { useLeagueHomeData, type MiniStandingRow } from '../../hooks/useLeagueHomeData';
import { hasShownScore, isLiveMatch } from '../../utils/homeMatches';
import {
  displayRoundLabel,
  finishedLabel,
  formatMatchDate,
  resultNote,
} from '../../utils/matchday';
import { myLeagueSummariesQuery } from '../../services/queries';
import ActiveLeagueDropdown from '../ActiveLeagueDropdown';
import Flag from '../Flag';
import { Skeleton } from '../SkeletonBlock';
import LeagueRulesModal from '../LeagueRulesModal';
import LeagueParticipantsDialog from '../league/LeagueParticipantsDialog';
import ParticipantsPill from '../league/ParticipantsPill';
import InkStamp from '../InkStamp';
import { VoterStack } from '../voters/SignVoters';
import MatchVotersModal from '../voters/MatchVotersModal';
import RoundParticipants from '../voters/RoundParticipants';
import { useMatchVoters } from '../../hooks/useMatchVoters';
import { useRoundParticipants } from '../../hooks/useRoundParticipants';
import type { Match, MatchVoter, MatchVoters, ParticipantScore } from '../../types/api';
import { rankByTotal, rankedCount } from '../../utils/leaderboardRank';
import { MATCH_KINDS } from '../../context/leagueKind';
import { boutBilling, fightOutcomes, fightResultText, weightClassLabel } from '../../utils/fights';
import { FightBadge, FightResultLine, FightTitleTag } from '../fight/FightResult';
import { PlayerAvatar, PlayerName, type PlayerRef } from '../PlayerCard';
import EmptyIllustration from '../EmptyIllustration';
import InviteFriendsCard from './InviteFriendsCard';
import AnimatedNumber from '../AnimatedNumber';
import { useFlip } from '../../hooks/useFlip';

const RANKING_SIZE = 5;
/** Filas de ranking y de tabla en escritorio: un número fijo, no lo que quepa en la pantalla. */
const DESKTOP_ROWS = 8;
const DESKTOP_QUERY = '(min-width: 721px)';
/** Partidos que se ven en el móvil antes de «Ver más». */
const MOBILE_MATCHES = 4;

function subscribeDesktop(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function useDesktop() {
  return useSyncExternalStore(
    subscribeDesktop,
    () => typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

function formatKickOff(date: string | null) {
  if (!date) return 'VS';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 'VS';
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function PanelHeader({
  title,
  icon,
  onSeeAll,
  children,
  reserveExtra = false,
  action,
}: {
  title: string;
  icon?: string;
  onSeeAll: () => void;
  /** Lo que sustituye a «Ver todo», como la píldora de resultados de la jornada. */
  action?: ReactNode;
  /** Lo que va entre el título y «Ver todo», como quién ya ha hecho su predicción. */
  children?: ReactNode;
  /** Deja ya el alto de `children` (44 px), que llega después: así no empuja lo de debajo. */
  reserveExtra?: boolean;
}) {
  return (
    <div
      className={`home-list-header mb-2.5${children ? ' has-extra' : ''}${reserveExtra ? ' min-h-11' : ''}`}
    >
      <h2>
        {icon && <span aria-hidden="true">{icon}</span>}
        <span>{title}</span>
      </h2>
      {children}
      {action ?? (
        <button type="button" className="home-link-btn" onClick={onSeeAll}>
          Ver todo →
        </button>
      )}
    </div>
  );
}

/** Fila compacta con posición, nombre y valor; la usan el ranking y la tabla de equipos. */
export function MiniRow({
  rank,
  name,
  crest,
  detail,
  value,
  highlighted = false,
  player,
  points,
  flipKey,
}: Pick<MiniStandingRow, 'name' | 'detail' | 'value'> & {
  /** Puntos de la fila: cuentan del valor anterior al nuevo en vez de saltar (sustituye a `value`). */
  points?: number;
  /** Clave de la fila para que se deslice al reordenarse (useFlip del contenedor). */
  flipKey?: string;
  /** Puesto, o «-» para quien no tiene puesto (cuota pendiente). */
  rank: number | string;
  crest?: ReactNode;
  highlighted?: boolean;
  /** Jugador de la fila: su foto y su nombre abren su cromo. */
  player?: PlayerRef;
}) {
  const nameClass = `text-[0.85rem] text-main overflow-hidden text-ellipsis whitespace-nowrap ${highlighted ? 'font-bold' : 'font-semibold'}`;
  return (
    <li
      data-flip-key={flipKey}
      className={`home-mini-row${highlighted ? ' is-me' : ''} flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-[8px] border bg-none ${highlighted ? 'border-[var(--marker-ink)]' : 'bg-[rgb(var(--ink-rgb)/0.04)] border-transparent'}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-4 text-center text-[0.78rem] text-muted shrink-0 tabular-nums">
          {rank}
        </span>
        {crest}
        {player ? (
          <>
            <PlayerAvatar
              url={player.avatarUrl}
              name={player.name}
              userId={player.userId}
              predictionId={player.predictionId}
              size={22}
            />
            <PlayerName {...player} className={nameClass}>
              {name}
            </PlayerName>
          </>
        ) : (
          <span className={nameClass}>{name}</span>
        )}
      </div>
      <div className="flex gap-2.5 text-[0.85rem] items-baseline shrink-0">
        {detail && <span className="text-muted text-[0.75rem]">{detail}</span>}
        <span className="font-extrabold text-main tabular-nums">
          {points === undefined ? (
            value
          ) : (
            <>
              <AnimatedNumber value={points} /> pts
            </>
          )}
        </span>
      </div>
    </li>
  );
}

function MatchCard({
  match,
  action,
  onOpen,
  voters,
  onShowVoters,
  twoWay = false,
  lateRound,
  earlyRound,
  reveal = false,
}: {
  match: Match;
  action: string;
  /** Tarjeta que acaba de aparecer con «Ver N más»: entra con un fundido corto. */
  reveal?: boolean;
  onOpen: () => void;
  /** Quién ha votado cada signo (o cada equipo en los cruces de cuadro), con el partido cerrado. */
  voters?: MatchVoters;
  onShowVoters?: (match: Match) => void;
  twoWay?: boolean;
  /** Jornada de la que viene un aplazado que se juega con la actual. */
  lateRound?: string;
  /** Jornada posterior de la que viene un adelantado que se juega con la actual. */
  earlyRound?: string;
}) {
  const isLive = isLiveMatch(match);
  const home = match.home || 'Local';
  const away = match.away || 'Visitante';
  // Una pelea de la UFC no tiene marcador: cada luchador lleva su W o L y debajo va cómo acabó.
  const outcomes = fightOutcomes(match.fight, match.finished);
  const hasScore = !match.fight && hasShownScore(match);
  const result = outcomes
    ? fightResultText({ homeTeam: home, awayTeam: away, fight: match.fight })
    : '';
  const matchName = `${home} - ${away}`;
  // UFC: junto a la hora, si es la estelar o la coestelar y, si no, la categoría.
  const fightTag = match.fight
    ? (boutBilling(match.fight) ??
      (match.fight.weightClass ? weightClassLabel(match.fight.weightClass) : null))
    : null;
  // Un empate de Copa decidido en los penaltis, o un partido que fue a la prórroga, lo dice bajo el marcador.
  const note = hasScore && match.finished ? resultNote(match.displayClock) : null;
  // Las fotos van dentro de la tarjeta: bajo cada equipo y, en las jornadas, el empate bajo el marcador.
  const voterStack = (list: MatchVoter[], label: string) =>
    voters && onShowVoters ? (
      <VoterStack
        list={list}
        label={label}
        matchName={matchName}
        onOpen={() => onShowVoters(match)}
      />
    ) : null;
  return (
    <div
      className={`home-match-card${isLive ? ' is-live' : ''}${reveal ? ' panel-in' : ''}`}
      // Nombre propio para que la tarjeta viaje a su sitio al reordenar la jornada.
      style={match.id ? { viewTransitionName: `home-match-${match.id}` } : undefined}
    >
      <button
        type="button"
        className="home-match-open"
        onClick={onOpen}
        aria-label={`${home} contra ${away}${result ? ` (${result})` : ''}${note ? ` (${note})` : ''}, ${action}`}
      />
      <div className="home-match-meta">
        <span>
          {formatMatchDate(match.date)}
          {fightTag && ` · ${fightTag}`}
          {lateRound && ` · Aplazado · ${displayRoundLabel(lateRound)}`}
          {earlyRound && ` · Adelantado · ${displayRoundLabel(earlyRound)}`}
        </span>
        <FightTitleTag fight={match.fight} />
        {isLive && (
          <InkStamp size="sm">
            <span className="live-dot" aria-hidden="true" />
            En directo
          </InkStamp>
        )}
      </div>
      <div className="home-match-teams">
        <div className="home-match-side home">
          <div className="home-match-team home">
            <span className="home-match-crest">
              <Flag
                team={match.home}
                logo={match.homeLogo || match.homeTeamLogo}
                badge={match.homeFlag}
                style={{ width: '22px', height: '22px' }}
              />
            </span>
            <span className="home-match-name">{home}</span>
          </div>
          {voterStack(voters?.home ?? [], twoWay ? home : '1')}
        </div>
        <div className="home-match-side">
          {/* UFC: la W y la L junto a «Final», siempre en el mismo sitio sea cual sea el nombre. */}
          <div className="home-match-result">
            {outcomes && <FightBadge outcome={outcomes.home} size="sm" />}
            <div
              className={`home-match-score${isLive ? ' is-live' : ''}${hasScore ? '' : ' is-pending'}`}
            >
              {hasScore
                ? `${match.home_score} - ${match.away_score}`
                : outcomes
                  ? 'Final'
                  : formatKickOff(match.date)}
            </div>
            {outcomes && <FightBadge outcome={outcomes.away} size="sm" />}
          </div>
          {voterStack(twoWay ? [] : (voters?.draw ?? []), 'X')}
        </div>
        <div className="home-match-side away">
          <div className="home-match-team away">
            <span className="home-match-name">{away}</span>
            <span className="home-match-crest">
              <Flag
                team={match.away}
                logo={match.awayLogo || match.awayTeamLogo}
                badge={match.awayFlag}
                style={{ width: '22px', height: '22px' }}
              />
            </span>
          </div>
          {voterStack(voters?.away ?? [], twoWay ? away : '2')}
        </div>
      </div>
      {outcomes && <FightResultLine fight={match.fight} className="home-match-fight" />}
      {note && <p className="home-match-note">{note.charAt(0).toUpperCase() + note.slice(1)}</p>}
    </div>
  );
}

/**
 * Portada de cualquier liga: cabecera con participantes y reglas, los partidos que tocan, el top del
 * ranking y una tabla corta de equipos. Los formatos solo cambian los datos (useLeagueHomeData).
 */
/** Filas de un panel mientras llegan sus datos. */
function SkeletonRows({ count, height }: { count: number; height: number }) {
  return (
    <div className="flex flex-col gap-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} height={height} radius={4} />
      ))}
    </div>
  );
}

/**
 * Los paneles de la portada con la forma que tendrán. Se enseñan hasta que llegan los partidos, el
 * ranking, la tabla y el aviso de predicciones pendientes, y entonces aparecen todos a la vez: si
 * no, cada panel pasaría de vacío a lleno por su cuenta y la página se iría estirando a saltos.
 */
function DashboardSkeleton() {
  return (
    <div
      className="home-dashboard-grid"
      role="status"
      aria-label="Cargando la liga"
      aria-busy="true"
    >
      <div className="flat-panel flex flex-col gap-2 min-w-0 p-4">
        <Skeleton width="40%" height={20} />
        <SkeletonRows count={5} height={74} />
      </div>
      <div className="home-dashboard-sidebar">
        <div className="flat-panel p-4 flex flex-col gap-2.5">
          <Skeleton width="30%" height={20} />
          <SkeletonRows count={5} height={32} />
        </div>
        <div className="flat-panel p-4 flex flex-col gap-2.5">
          <Skeleton width="30%" height={20} />
          <SkeletonRows count={5} height={32} />
        </div>
      </div>
    </div>
  );
}

/** `afterHero` va justo bajo el título de la liga: el cierre de una liga terminada. */
export default function LeagueHomeDashboard({ afterHero }: { afterHero?: ReactNode }) {
  const {
    activeGroupId,
    activeGroupName,
    activeCompetitionName,
    activeGroupRules,
    leaderboardData,
    userId,
    isAuthenticated,
    activeGroupPoolFormat,
    leagueKind,
    activeGroupWinnerOnly,
    loading: loadingOfficialData,
    loadingLeaderboard,
    userGroups,
    isDemoMode,
  } = useAppContext();
  const { data: summaries, isLoading: loadingSummaries } = useQuery(
    myLeagueSummariesQuery(isAuthenticated),
  );
  const summary = summaries?.find((s) => s.groupId.toString() === activeGroupId?.toString());
  const pending = summary?.pendingPredictions ?? 0;
  // Solo quien la creó: el inicio invita al grupo antes que nada.
  const joinCode = userGroups?.find((g) => g.id.toString() === activeGroupId?.toString())?.joinCode;
  // Con cuota, el resumen cuenta solo a quien ha pagado: «estás tú solo» saldría con la liga llena.
  const feeGroup = userGroups?.find((g) => g.id.toString() === activeGroupId?.toString());
  const alone =
    summary?.participants === 1 && !(feeGroup?.entryFee && (leaderboardData?.length ?? 0) > 1);
  const inviteCode = !isDemoMode && alone ? joinCode : null;
  const { subtitle, matches, standings, loading: loadingHomeData } = useLeagueHomeData();
  const settling = loadingOfficialData || loadingLeaderboard || loadingHomeData || loadingSummaries;
  const navigate = useNavigate();
  const [showRules, setShowRules] = useState(false);
  const [showParticipants, setShowParticipants] = useState(false);
  const [votersMatch, setVotersMatch] = useState<Match | null>(null);
  // Liga en la que se ha subido arriba el otro bloque de la jornada: al cambiar de liga se vuelve
  // al orden de entrada.
  const [resultsGroup, setResultsGroup] = useState<string | null>(null);
  const flipped = matches.flipped ?? [];
  const viewingResults = flipped.length > 0 && resultsGroup === String(activeGroupId);
  const shownMatches = viewingResults ? flipped : matches.items;
  const blockName = (match: Match) => (match.finished ? 'Resultados' : 'Por jugar');
  // Las tarjetas se deslizan a su nuevo sitio en vez de saltar.
  const toggleResults = () => {
    const apply = () => setResultsGroup(viewingResults ? null : String(activeGroupId));
    if (
      typeof document.startViewTransition === 'function' &&
      document.visibilityState === 'visible' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      // Los menús solo llevan nombre de transición mientras dura: puesto siempre, la barra fija
      // del iPhone se descolocaba al hacer scroll.
      const root = document.documentElement;
      root.classList.add('is-reordering');
      const done = () => root.classList.remove('is-reordering');
      document.startViewTransition(() => flushSync(apply)).finished.then(done, done);
    } else {
      apply();
    }
  };
  // El servidor solo devuelve los partidos ya cerrados: los abiertos siguen ocultos. En las ligas de
  // cuadro cada uno aparece bajo el equipo que pasa en su pronóstico, sin empate.
  const voters = useMatchVoters(activeGroupId, [
    ...new Set(matches.items.map((match) => match.id).filter(Boolean)),
  ]);
  const twoWayVoters = activeGroupPoolFormat !== 'MATCH_DAY' || activeGroupWinnerOnly;
  // Quién ya ha hecho su predicción en la jornada: solo las ligas por jornadas y solo el quién.
  const participants = useRoundParticipants(
    activeGroupId,
    matches.items.map((match) => match.id).filter(Boolean),
    isAuthenticated && MATCH_KINDS[leagueKind],
  );

  const activeGroup = userGroups?.find((g) => g.id.toString() === activeGroupId?.toString());
  const administers = Boolean(
    activeGroup &&
    userId &&
    (String(activeGroup.adminUserId) === String(userId) ||
      activeGroup.adminUserIds?.some((id) => String(id) === String(userId))),
  );

  // La competición solo se muestra si aporta información nueva respecto al nombre de la liga.
  const showCompetition =
    Boolean(activeCompetitionName) &&
    (activeCompetitionName ?? '').trim().toLowerCase() !==
      (activeGroupName || '').trim().toLowerCase();
  const participantCount = leaderboardData?.length || 0;
  const tableTotal = standings?.rows.length ?? 0;
  const desktop = useDesktop();
  const rankingLimit = desktop ? DESKTOP_ROWS : RANKING_SIZE;
  const tableLimit =
    standings?.previewLimit === undefined
      ? tableTotal
      : desktop
        ? DESKTOP_ROWS
        : standings.previewLimit;
  // Puesto de cada uno con el criterio de la clasificación completa: los empatados lo comparten y
  // quien tiene la cuota pendiente no tiene puesto ni cuenta.
  const ranks = rankByTotal(leaderboardData ?? []);
  const rankedTotal = rankedCount(leaderboardData ?? []);
  // Tu fila se busca por cuenta, no por nombre: dos participantes pueden llamarse igual.
  const isMine = (p: ParticipantScore) =>
    userId != null && p.userId?.toString() === userId.toString();
  const me = (leaderboardData ?? []).find(isMine);
  const myRank = me ? ranks.get(me) : null;
  // Si quedas fuera de los primeros, tu fila ocupa la última: siempre te ves en el ranking.
  // Quien tiene la cuota pendiente no tiene puesto: va detrás de los que sí, como en el ranking.
  const firstParticipants = [...(leaderboardData ?? [])]
    .sort((a, b) => Number(Boolean(a.pending)) - Number(Boolean(b.pending)))
    .slice(0, rankingLimit);
  const topParticipants =
    me && rankingLimit > 0 && !firstParticipants.includes(me)
      ? [...firstParticipants.slice(0, rankingLimit - 1), me]
      : firstParticipants;
  // Solo en la liga y sin puntos, una fila con tu 0 no dice nada: se enseña qué saldrá aquí. Con
  // amigos se ve la lista aunque vayan a cero, porque enseña quién está en la liga.
  const showRanking = topParticipants.length > 1 || topParticipants.some((p) => (p.total || 0) > 0);
  // En el móvil la lista larga de partidos no entierra el ranking: se enseñan los primeros.
  const [allMatchesGroup, setAllMatchesGroup] = useState<string | null>(null);
  const collapsed =
    shownMatches.length > MOBILE_MATCHES && allMatchesGroup !== String(activeGroupId);
  // La mini clasificación se desliza al cambiar el orden o quién la forma.
  const rankingFlip = useFlip<HTMLOListElement>(
    topParticipants.map((p) => `${p.id ?? p.userId}:${p.total ?? 0}`).join('|'),
  );

  return (
    <section className="view-section active max-w-270 my-0 mx-auto pt-1 pb-6 px-0">
      <MatchVotersModal
        voters={votersMatch ? (voters.get(votersMatch.id) ?? null) : null}
        homeTeam={votersMatch?.home || 'Local'}
        awayTeam={votersMatch?.away || 'Visitante'}
        homeLogo={votersMatch?.homeLogo || votersMatch?.homeTeamLogo}
        awayLogo={votersMatch?.awayLogo || votersMatch?.awayTeamLogo}
        homeScore={votersMatch?.home_score}
        awayScore={votersMatch?.away_score}
        live={Boolean(votersMatch && isLiveMatch(votersMatch))}
        status={
          !votersMatch
            ? undefined
            : votersMatch.finished
              ? finishedLabel(votersMatch.displayClock)
              : isLiveMatch(votersMatch)
                ? votersMatch.displayClock || 'En directo'
                : undefined
        }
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
      {showRules && (
        <LeagueRulesModal
          group={{
            ...activeGroup,
            id: activeGroupId,
            name: activeGroupName,
            rules: activeGroupRules,
          }}
          onClose={() => setShowRules(false)}
        />
      )}

      <header className="home-hero flat-panel">
        <div className="home-hero-info">
          <ActiveLeagueDropdown variant="title" fallbackName="Mi Porra" />
          {/* Una sola línea: la competición, cuántos juegan y, al fondo, las reglas. */}
          <div className="home-hero-pills is-meta">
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
            <button type="button" className="home-hero-rules" onClick={() => setShowRules(true)}>
              <ScrollText size={15} strokeWidth={2.25} aria-hidden="true" />
              Reglas
            </button>
            {administers && (
              <button
                type="button"
                className="home-hero-rules"
                onClick={() =>
                  void navigate(`/mis-ligas?administrar=${activeGroupId}&desde=inicio`)
                }
              >
                <Settings size={15} strokeWidth={2.25} aria-hidden="true" />
                Administrar
              </button>
            )}
          </div>
        </div>
      </header>
      {afterHero}
      {!settling && inviteCode && <InviteFriendsCard joinCode={inviteCode} />}

      {settling ? (
        <DashboardSkeleton />
      ) : (
        <>
          {(me || pending > 0) && (
            <div className="home-status flat-panel content-in">
              {me && (
                <button
                  type="button"
                  className="home-status-me"
                  onClick={() => navigate('/ranking')}
                >
                  <span className="home-status-label">Tu puesto</span>
                  <span className="home-status-value">
                    {myRank ? (
                      <>
                        <strong>
                          <AnimatedNumber value={myRank} />.<span className="ordinal">º</span>
                        </strong>{' '}
                        de {rankedTotal} · <AnimatedNumber value={me.total || 0} /> pts
                      </>
                    ) : (
                      <>Falta pagar la cuota</>
                    )}
                  </span>
                  {!myRank && activeGroup?.entryFeeNote && (
                    <span className="home-status-fee">{activeGroup.entryFeeNote}</span>
                  )}
                </button>
              )}
              {pending > 0 ? (
                <button
                  type="button"
                  className="home-status-cta"
                  onClick={() => navigate(matches.to)}
                >
                  Predecir (<AnimatedNumber value={pending} />) →
                </button>
              ) : (
                me && matches.items.length > 0 && <span className="home-status-ok">Al día</span>
              )}
            </div>
          )}

          <div className="home-dashboard-grid content-in">
            <div
              className={`home-matches flat-panel flex flex-col gap-2 min-w-0${collapsed ? ' is-collapsed' : ''}`}
            >
              <PanelHeader
                title={matches.title}
                onSeeAll={() => navigate(matches.allTo)}
                reserveExtra={MATCH_KINDS[leagueKind]}
                action={
                  flipped.length > 0 ? (
                    <button
                      type="button"
                      className="home-hero-pill-btn shrink-0"
                      onClick={toggleResults}
                    >
                      {/* Los dos rótulos ocupan el mismo hueco: la píldora no cambia de ancho. */}
                      <span className="home-hero-pill is-swap">
                        {['Por jugar', 'Resultados'].map((label) => {
                          const current =
                            label === blockName(shownMatches[shownMatches.length - 1]);
                          return (
                            <span
                              key={label}
                              aria-hidden={!current}
                              className={current ? '' : 'is-off'}
                            >
                              {label}
                            </span>
                          );
                        })}
                      </span>
                    </button>
                  ) : undefined
                }
              >
                <RoundParticipants participants={participants} roundLabel={matches.title} />
              </PanelHeader>
              {shownMatches.length > 0 ? (
                shownMatches.map((match, index) => (
                  <div
                    key={match.id || match.home + match.away}
                    className={`contents${index >= MOBILE_MATCHES ? ' home-match-extra' : ''}`}
                  >
                    {/* Cada bloque lleva su rótulo: lo que queda por jugar y los resultados. */}
                    {flipped.length > 0 &&
                      (index === 0 || shownMatches[index - 1].finished !== match.finished) && (
                        <div
                          className="home-match-divider"
                          role="separator"
                          style={{
                            viewTransitionName: match.finished
                              ? 'home-block-results'
                              : 'home-block-pending',
                          }}
                        >
                          {blockName(match)}
                        </div>
                      )}
                    <MatchCard
                      match={match}
                      // Empezado el partido, la tarjeta enseña quién eligió cada opción; antes, lleva a
                      // hacer tu predicción (las de los demás siguen ocultas hasta el pitido inicial).
                      action={
                        voters.has(match.id) ? 'ver quién ha elegido cada opción' : matches.action
                      }
                      onOpen={() => {
                        if (voters.has(match.id)) return setVotersMatch(match);
                        // Un adelantado o un aplazado de otra jornada abre la suya, no la actual.
                        const round =
                          matches.earlyRounds?.get(match.id) ?? matches.lateRounds?.get(match.id);
                        void navigate(matches.to, round ? { state: { round } } : undefined);
                      }}
                      voters={voters.get(match.id)}
                      onShowVoters={setVotersMatch}
                      twoWay={twoWayVoters}
                      lateRound={matches.lateRounds?.get(match.id)}
                      earlyRound={matches.earlyRounds?.get(match.id)}
                      reveal={index >= MOBILE_MATCHES && allMatchesGroup === String(activeGroupId)}
                    />
                  </div>
                ))
              ) : (
                <div className="flat-panel p-6 text-center text-muted">{matches.empty}</div>
              )}
              {collapsed && (
                <button
                  type="button"
                  className="home-matches-more"
                  onClick={() => setAllMatchesGroup(String(activeGroupId))}
                >
                  Ver {shownMatches.length - MOBILE_MATCHES} más
                </button>
              )}
            </div>

            <div className="home-dashboard-sidebar">
              <div className="home-summary-panel flat-panel p-4">
                <PanelHeader title="Ranking" onSeeAll={() => navigate('/ranking')} />
                {showRanking ? (
                  <ol
                    ref={rankingFlip}
                    className="flex flex-col gap-1.5 m-0 p-0 list-none"
                    aria-label="Top del ranking"
                  >
                    {topParticipants.map((p, index) => {
                      const isMe = isMine(p);
                      return (
                        <MiniRow
                          key={p.id ?? `member-${p.userId ?? index}`}
                          rank={ranks.get(p) ?? '-'}
                          name={`${p.name}${isMe ? ' (Tú)' : ''}`}
                          value={`${p.total || 0} pts`}
                          points={p.total || 0}
                          flipKey={String(p.id ?? `member-${p.userId ?? index}`)}
                          highlighted={isMe}
                          player={{
                            name: p.name,
                            userId: p.userId,
                            avatarUrl: p.avatarUrl,
                            predictionId: p.id,
                          }}
                        />
                      );
                    })}
                  </ol>
                ) : (
                  <div className="text-center p-2">
                    <EmptyIllustration kind="ranking" className="is-compact" />
                    <p className="m-0 font-bold text-main text-balance">Aún no hay puntuaciones</p>
                    <p className="mt-1 mb-0 text-muted text-[0.85rem] text-pretty">
                      El ranking se llena con los primeros resultados.
                    </p>
                    {pending > 0 && (
                      <button
                        type="button"
                        className="home-status-cta mt-3"
                        onClick={() => navigate(matches.to)}
                      >
                        Predecir (<AnimatedNumber value={pending} />) →
                      </button>
                    )}
                  </div>
                )}
              </div>

              {standings && standings.rows.length > 0 && (
                <div className="home-summary-panel flat-panel p-4">
                  <PanelHeader title={standings.title} onSeeAll={() => navigate(standings.to)} />
                  <ol
                    className="flex flex-col gap-1.5 m-0 p-0 list-none"
                    aria-label={standings.title}
                  >
                    {standings.rows.slice(0, tableLimit).map((row) => (
                      <MiniRow
                        key={row.team}
                        {...row}
                        crest={
                          <Flag
                            team={row.team}
                            logo={row.logo}
                            style={{ width: '20px', height: '20px' }}
                          />
                        }
                      />
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
