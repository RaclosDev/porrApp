import type { Match, MatchVoter, MatchVoters } from '../../../types/api';
import {
  boutBilling,
  fightOutcomes,
  fightResultText,
  weightClassLabel,
} from '../../../utils/fights';
import { hasShownScore, isLiveMatch } from '../../../utils/homeMatches';
import { displayRoundLabel, liveClock, resultNote } from '../../../utils/matchday';
import { parseTennisScore, tennisEndingLabel } from '../../../utils/tennisScore';
import { FightBadge, FightResultLine, FightTitleTag } from '../../fight/FightResult';
import Flag from '../../Flag';
import InkStamp from '../../InkStamp';
import { VoterStack } from '../../voters/SignVoters';

function formatKickOff(date: string | null) {
  if (!date) return 'VS';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 'VS';
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

/** Tarjeta de un partido de la portada. */
export default function MatchCard({
  match,
  action,
  onOpen,
  voters,
  onShowVoters,
  twoWay = false,
  lateRound,
  earlyRound,
}: {
  match: Match;
  action: string;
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
  const clock = isLive && !match.fight ? liveClock(match.displayClock) : null;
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
  // En un cuadro propio, que solo guarda el marcador y el ganador, dice quién pasa.
  const drawWinner =
    match.round?.startsWith('bracket-') && match.home_score === match.away_score
      ? match.winner
      : null;
  // Tenis: «retirada» o «W.O.», que no llega a tener marcador.
  const ending = match.finished ? tennisEndingLabel(parseTennisScore(match.displayClock)) : null;
  const endingWinner = ending && match.winner ? `gana ${match.winner}` : null;
  const note = !match.finished
    ? null
    : ending
      ? [hasScore && ending, endingWinner].filter(Boolean).join(' · ')
      : hasScore
        ? (resultNote(match.displayClock) ?? (drawWinner && `Pasa ${drawWinner}`))
        : null;
  const spokenNote = ending ? [ending, endingWinner].filter(Boolean).join(', ') : note;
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
  const tags = [
    fightTag,
    lateRound && `Aplazado · ${displayRoundLabel(lateRound)}`,
    earlyRound && `Adelantado · ${displayRoundLabel(earlyRound)}`,
  ].filter(Boolean);
  return (
    <div
      className={`home-match-card${isLive ? ' is-live' : ''}`}
      // Nombre propio para que la tarjeta viaje a su sitio al reordenar la jornada.
      style={match.id ? { viewTransitionName: `home-match-${match.id}` } : undefined}
    >
      <button
        type="button"
        className="home-match-open"
        onClick={onOpen}
        aria-label={`${home} contra ${away}${result ? ` (${result})` : ''}${spokenNote ? ` (${spokenNote})` : ''}, ${action}`}
      />
      {/* El día va en el rótulo de la lista y la hora, entre los equipos: aquí solo lo que se sale de lo normal. */}
      {(tags.length > 0 || isLive || match.fight) && (
        <div className="home-match-meta">
          <span>{tags.join(' · ')}</span>
          <FightTitleTag fight={match.fight} />
          {isLive && (
            <InkStamp size="sm">
              <span className="live-dot" aria-hidden="true" />
              {clock ? (
                <>
                  <span className="sr-only">En directo: </span>
                  {clock}
                </>
              ) : (
                'En directo'
              )}
            </InkStamp>
          )}
        </div>
      )}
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
                  : (ending ?? formatKickOff(match.date))}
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
