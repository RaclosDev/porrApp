import { pointsUnit } from '../../utils/points';
import Flag from '../Flag';
import AnimatedNumber from '../AnimatedNumber';
import { CalendarDays, Minus, Plus, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import SignVoters from '../voters/SignVoters';
import FocusPick from './FocusPick';
import { watchedPrediction } from './watchedPick';
import type { MatchdayFixture, MatchVoters } from '../../types/api';
import {
  allowsDraw,
  resultNote,
  formatMatchDate,
  isLiveFixture,
  liveClock,
  liveLabel,
  matchTime,
  MAX_PICKED_GOALS,
  scoringDetailsText,
  tennisLoserSets,
  tennisPick,
  tennisPickedLoserSets,
  tennisPickedSign,
  withGoal,
  type DraftPrediction,
  type MatchSign,
} from '../../utils/matchday';
import { celebrate } from '../../utils/celebrate';
import { parseTennisScore, tennisEndingLabel } from '../../utils/tennisScore';

interface FixtureCardProps {
  fixture: MatchdayFixture;
  prediction: DraftPrediction;
  /** El partido o la porra están cerrados. */
  locked: boolean;
  /** Mientras se guarda no se puede editar. */
  onQuickSign: (matchId: number, sign: MatchSign) => void;
  /** Sin él no sale el botón de ver las predicciones de la liga (la demo de la portada). */
  onShowFriends?: (fixture: MatchdayFixture) => void;
  /** Quién ha votado cada signo; solo llega cuando el partido está cerrado. */
  voters?: MatchVoters;
  onShowVoters?: (fixture: MatchdayFixture) => void;
  /** Persona a la que se está mirando: sale lo suyo y nada mío. Abierto, sigue oculto y no se puede tocar. */
  focus?: { userId: number; name: string };
  /** Liga superviviente: se elige un equipo que gane en vez de un signo 1X2. */
  survivor?: SurvivorOptions;
  /**
   * Clave estable (liga, persona y partido) para celebrar una sola vez un resultado exacto. Sin
   * ella, la tarjeta no celebra (la demo de la portada).
   */
  celebrateKey?: string;
  /** Tenis: se elige quién gana y, si se quiere, los sets. */
  onTennisPick?: (matchId: number, prediction: DraftPrediction) => void;
  /** Fútbol: se puede predecir el marcador además del signo, si la liga lo tiene encendido. */
  onScorePick?: (matchId: number, prediction: DraftPrediction) => void;
  /** La lista ya dice el día en su rótulo: la tarjeta lleva solo la hora y no repite que está abierta. */
  underDay?: boolean;
  /** El servidor aún no ha confirmado lo elegido: la marca de «hecho» espera. */
  pending?: boolean;
  /** Lo elegido no ha podido llegar al servidor: sin red o con el guardado fallido. */
  notSent?: boolean;
}

export interface SurvivorOptions {
  /** La elección de esta jornada ya está cerrada: no se puede cambiar por otra. */
  pickClosed?: boolean;
  /** Equipos ya usados en otras jornadas, con la jornada en que se eligieron. */
  usedTeams: Map<number, string>;
  /** Eliminado: ya no puede elegir. */
  eliminated: boolean;
  /** En esta liga un empate también supera la jornada; sin él, no se sabe. */
  drawSurvives?: boolean;
  onPick: (matchId: number, sign: '1' | '2') => void;
}

const SIGNS: MatchSign[] = ['1', 'X', '2'];
/** Sin empate (NFL): se elige quién gana. */
const WINNER_SIGNS: MatchSign[] = ['1', '2'];
const CREST_STYLE = { width: '24px', height: '24px' };

/** Tarjeta de un partido: estado, signo 1X2 pronosticado y puntos obtenidos. */
export default function FixtureCard({
  fixture,
  prediction: own,
  locked,
  onQuickSign,
  onShowFriends,
  voters,
  onShowVoters,
  focus,
  survivor,
  celebrateKey,
  onTennisPick,
  onScorePick,
  underDay = false,
  pending = false,
  notSent = false,
}: FixtureCardProps) {
  const card = useRef<HTMLDivElement>(null);
  // Mirando a otra persona, lo mío no sale: en un partido cerrado, lo suyo; en uno abierto, nada.
  const watching = focus ?? null;
  const prediction = watching ? watchedPrediction(voters, watching.userId) : own;
  const hidden = watching !== null && !locked;
  const tennisSets = onTennisPick && fixture.setsToWin ? fixture.setsToWin : null;
  const inputDisabled = locked;
  // El signo pulsado se pinta al momento; su marca, con un pequeño salto, cuando ha quedado guardado.
  const tapped = useRef<MatchSign | null>(null);
  const [justPicked, setJustPicked] = useState<MatchSign | null>(null);
  useEffect(() => {
    if (pending || !tapped.current || tapped.current !== prediction.sign) return;
    setJustPicked(tapped.current);
    tapped.current = null;
  }, [pending, prediction.sign]);
  useEffect(() => {
    if (!justPicked) return;
    const timer = window.setTimeout(() => setJustPicked(null), 900);
    return () => window.clearTimeout(timer);
  }, [justPicked]);
  const scorePick = Boolean(onScorePick && fixture.scorePick && !survivor);
  const hasScore = prediction.homeScore !== '' && prediction.awayScore !== '';
  const teams = [
    { side: 'home', team: fixture.homeTeam, logo: fixture.homeTeamLogo },
    { side: 'away', team: fixture.awayTeam, logo: fixture.awayTeamLogo },
  ] as const;
  const matchName = `${fixture.homeTeam} - ${fixture.awayTeam}`;
  const points = fixture.pointsAwarded;
  const scored = points != null && points > 0;
  const { actualHomeScore: home, actualAwayScore: away } = fixture;
  const resultSign: MatchSign | null =
    tennisSets && fixture.finished && fixture.winnerSign
      ? fixture.winnerSign
      : fixture.finished && home != null && away != null
        ? home > away
          ? '1'
          : home === away
            ? 'X'
            : '2'
        : null;
  const inPlay = fixture.status === 'LIVE' || fixture.status === 'PAUSED';
  const series = fixture.sport === 'LEAGUE_OF_LEGENDS';
  const winnerOnly = !allowsDraw(fixture.sport);
  // Qué predijo la persona a la que se mira, en palabras, y si acertó.
  const watchedTeam =
    prediction.sign === '1' ? fixture.homeTeam : prediction.sign === '2' ? fixture.awayTeam : null;
  const oneXTwo = !survivor && !tennisSets && !winnerOnly;
  const watchedText =
    prediction.sign === ''
      ? null
      : `${watchedTeam ? `${survivor ? '' : 'gana '}${watchedTeam}` : 'empate'}${oneXTwo ? ` (${prediction.sign})` : ''}${scorePick && hasScore ? ` · ${prediction.homeScore}-${prediction.awayScore}` : ''}`;
  const savedByDraw = survivor && resultSign === 'X';
  const watchedHit =
    resultSign === null || (savedByDraw && survivor.drawSurvives === undefined)
      ? null
      : savedByDraw
        ? Boolean(survivor.drawSurvives)
        : prediction.sign === resultSign;
  const note = fixture.finished ? resultNote(fixture.displayClock) : null;
  // Tenis: los juegos de cada set y, si no se jugó entero, cómo acabó (retirada, W.O.).
  const tennisScore = tennisSets && !series ? parseTennisScore(fixture.displayClock) : null;
  const tennisEnding = tennisEndingLabel(tennisScore);
  const tennisGames = tennisScore && tennisScore.sets.length > 0 ? tennisScore.sets : null;
  // Terminado sin predicción: también se dice que no suma, para que cada partido cerrado tenga su balance.
  // En superviviente solo se juega un partido por jornada: los demás no tienen balance que mostrar.
  const showPoints = survivor
    ? (fixture.finished || inPlay) && points != null
    : (fixture.finished || inPlay) && (points != null || fixture.finished);

  // Hito raro (O6): resultado exacto. Solo de un partido reciente, para que una jornada antigua
  // no suelte una lluvia de papelitos al abrirla; el resto de veces la clave ya está gastada.
  const exactHit = fixture.finished && fixture.isExactScore === true && !survivor && !watching;
  const matchDate = fixture.matchDate;
  useEffect(() => {
    if (!celebrateKey || !exactHit || !matchDate) return;
    const ago = Date.now() - new Date(matchDate).getTime();
    if (ago < 0 || ago > 48 * 3600 * 1000) return;
    celebrate({ key: celebrateKey, from: card.current });
  }, [celebrateKey, exactHit, matchDate]);

  return (
    <div
      ref={card}
      id={`partido-${fixture.matchId}`}
      className={`md-match${locked ? ' is-locked' : ''}`}
    >
      {fixture.competitionName && <p className="md-match-competition">{fixture.competitionName}</p>}
      <div className="md-match-top">
        <span className="inline-flex items-center gap-1.5">
          {underDay ? (
            <span className="md-match-time">{matchTime(fixture.matchDate)}</span>
          ) : (
            <>
              <CalendarDays size={12} aria-hidden="true" />
              {formatMatchDate(fixture.matchDate)}
            </>
          )}
          {fixture.bestOf != null && fixture.bestOf > 0 && (
            <span className="md-best-of">Al mejor de {fixture.bestOf}</span>
          )}
          {!locked && fixture.lockAt && fixture.lockAt !== fixture.matchDate && (
            <span className="md-lock-at">· Cierra {formatMatchDate(fixture.lockAt)}</span>
          )}
        </span>
        <div className="md-match-status-actions">
          {onShowFriends && (
            <button
              type="button"
              className="md-friends-btn"
              onClick={() => onShowFriends(fixture)}
              aria-label={`Ver predicciones de ${matchName}`}
              title="Ver predicciones de la liga"
            >
              <Users size={15} aria-hidden="true" />
            </button>
          )}
          {fixture.finished ? (
            <span className="md-badge is-finished">
              {tennisScore
                ? tennisEnding
                  ? `Final · ${tennisEnding}`
                  : 'Final'
                : home != null && away != null
                  ? `Final ${home} - ${away}${note ? ` · ${note}` : ''}`
                  : tennisSets && !series
                    ? 'Final · retirada o W.O.'
                    : 'Final'}
            </span>
          ) : isLiveFixture(fixture) ? (
            <span className="md-badge is-live">
              <span className="live-dot" aria-hidden="true" />
              {tennisGames ? (
                'En juego'
              ) : tennisSets && home != null && away != null ? (
                `En juego · ${home}-${away}`
              ) : home != null && away != null ? (
                <>
                  <span className="sr-only">En juego: </span>
                  {`${home} - ${away} · ${liveClock(fixture.displayClock) ?? 'En juego'}`}
                </>
              ) : (
                liveLabel(fixture.displayClock)
              )}
            </span>
          ) : fixture.awaitingTeams ? (
            <span className="md-badge is-pending">Por definir</span>
          ) : locked ? (
            <span className="md-badge is-locked" title={fixture.lockReason ?? undefined}>
              Cerrado
            </span>
          ) : notSent && !watching ? (
            <span className="md-badge is-unsent">Sin enviar</span>
          ) : underDay ? null : (
            <span className="md-badge is-open">Abierto</span>
          )}
        </div>
      </div>

      <div className="md-team-rows">
        {teams.map(({ side, team, logo }) => (
          <div key={side} className="md-team-row">
            <span className="md-crest">
              <Flag team={team} logo={logo} style={CREST_STYLE} />
            </span>
            <span
              className={`md-team-name${
                tennisSets && resultSign && resultSign !== (side === 'home' ? '1' : '2')
                  ? ' is-loser'
                  : ''
              }`}
            >
              {team}
            </span>
            {tennisGames && (
              <span className="md-set-games" aria-label={`Juegos de ${team} por set`}>
                {tennisGames.map((set, index) => {
                  const own = side === 'home' ? set.home : set.away;
                  const rival = side === 'home' ? set.away : set.home;
                  return (
                    <span
                      key={index}
                      className={`md-set-game${own > rival ? ' is-won' : ''}${(set.tiebreak ?? 0) > 9 ? ' has-long-tiebreak' : ''}`}
                    >
                      {own}
                      {set.tiebreak != null && own < rival && <sup>{set.tiebreak}</sup>}
                    </span>
                  );
                })}
              </span>
            )}
            {scorePick && !locked && !watching && (
              <GoalPicker
                team={team}
                goals={side === 'home' ? prediction.homeScore : prediction.awayScore}
                onStep={(delta) =>
                  onScorePick?.(fixture.matchId, withGoal(prediction, side, delta))
                }
              />
            )}
          </div>
        ))}
      </div>
      {scorePick && locked && hasScore && !watching && (
        <p className="md-match-note">
          Tu marcador:{' '}
          <strong>
            {prediction.homeScore}-{prediction.awayScore}
          </strong>
        </p>
      )}
      {fixture.ownMove && <p className="md-match-note">Cerrado para ti: moviste este partido.</p>}
      {fixture.awaitingTeams && !fixture.finished && (
        <p className="md-match-note">
          {fixture.lockReason ?? 'Se abre cuando se conozcan los dos equipos'}
        </p>
      )}

      {hidden ? null : tennisSets && onTennisPick ? (
        <TennisPick
          fixture={fixture}
          setsToWin={tennisSets}
          unit={series ? 'Partidas' : 'Sets'}
          prediction={prediction}
          resultSign={resultSign}
          locked={inputDisabled}
          watching={watching !== null}
          onPick={(next) => onTennisPick(fixture.matchId, next)}
        />
      ) : survivor ? (
        <SurvivorPick
          fixture={fixture}
          sign={prediction.sign}
          resultSign={resultSign}
          locked={inputDisabled}
          watching={watching !== null}
          options={survivor}
        />
      ) : (
        <div
          className={`md-signs${winnerOnly ? ' md-survivor' : ''}`}
          role="group"
          aria-label={`Predicción de ${matchName}`}
        >
          {(winnerOnly ? WINNER_SIGNS : SIGNS).map((s) => {
            const isSelected = prediction.sign === s;
            // Mirando a otra persona solo se pinta en verde su acierto: el resultado ya sale arriba.
            const isResult = resultSign === s && (!watching || isSelected);
            const winner = s === '1' ? fixture.homeTeam : fixture.awayTeam;
            return (
              <button
                key={s}
                type="button"
                disabled={inputDisabled}
                onClick={() => {
                  // El marcador ya da este signo: no se borra.
                  if (scorePick && hasScore && prediction.sign === s) return;
                  if (prediction.sign !== s) tapped.current = s;
                  onQuickSign(fixture.matchId, s);
                }}
                className={`md-sign-btn${winnerOnly ? ' md-survivor-btn' : ''}${justPicked === s && isSelected ? ' is-just-picked' : ''}${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && resultSign && !isResult ? ' is-miss' : ''}`}
                aria-label={`${winnerOnly ? `Predecir que gana ${winner}` : `Predecir ${s}`} en ${matchName}${isResult ? ' (resultado final)' : ''}`}
                aria-pressed={isSelected}
              >
                {winnerOnly ? <span className="md-survivor-team">{winner}</span> : s}
              </button>
            );
          })}
        </div>
      )}
      {voters && onShowVoters && (
        <SignVoters
          voters={voters}
          matchName={matchName}
          onOpen={() => onShowVoters(fixture)}
          twoWay={winnerOnly}
        />
      )}

      {watching && (
        <FocusPick
          name={watching.name}
          fixture={fixture}
          locked={locked}
          voters={voters}
          pick={watchedText}
          hit={watchedHit}
          survivor={Boolean(survivor)}
        />
      )}

      {/* Desglose de puntos si el partido ya ha finalizado */}
      {showPoints && !watching && (
        <div className={`md-points${scored ? ' is-hit' : ''}`}>
          <span className="md-points-text">
            {fixture.finished ? '' : 'Provisional · '}
            {points == null
              ? 'Sin predicción'
              : scoringDetailsText(fixture.scoringDetails, fixture.sport, scored) ||
                (scored ? 'Acertaste' : 'No acertaste')}
          </span>
          {!survivor && (
            <span className="md-points-value">
              <AnimatedNumber
                value={scored ? (points ?? 0) : 0}
                format={(n) => `${scored ? '+' : ''}${Math.round(n)} ${pointsUnit(Math.round(n))}`}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Goles de un equipo en el marcador pronosticado, con − y +. */
function GoalPicker({
  team,
  goals,
  onStep,
}: {
  team: string;
  goals: string;
  onStep: (delta: 1 | -1) => void;
}) {
  return (
    <span className="md-goals" role="group" aria-label={`Goles de ${team}`}>
      <button
        type="button"
        className="md-goals-btn"
        aria-label={`Quitar un gol a ${team}`}
        disabled={goals === '0'}
        onClick={() => onStep(-1)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <output className="md-goals-value" aria-label={`Goles de ${team} en tu predicción`}>
        {goals === '' ? '–' : goals}
      </output>
      <button
        type="button"
        className="md-goals-btn"
        aria-label={`Sumar un gol a ${team}`}
        disabled={Number(goals) >= MAX_PICKED_GOALS}
        onClick={() => onStep(1)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </span>
  );
}

interface TennisPickProps {
  fixture: MatchdayFixture;
  setsToWin: number;
  /** Qué se cuenta: los sets del tenis o las partidas de una serie del LoL. */
  unit: 'Sets' | 'Partidas';
  prediction: DraftPrediction;
  resultSign: MatchSign | null;
  locked: boolean;
  /** Es la predicción de otra persona: en verde solo sale su acierto. */
  watching: boolean;
  onPick: (prediction: DraftPrediction) => void;
}

/**
 * Tenis y series del LoL: un botón por jugador o equipo para elegir quién gana y, debajo, los sets o
 * las partidas (opcionales). Volver a pulsar el resultado elegido lo quita y deja solo el ganador.
 */
function TennisPick({
  fixture,
  setsToWin,
  unit,
  prediction,
  resultSign,
  locked,
  watching,
  onPick,
}: TennisPickProps) {
  const sign = tennisPickedSign(prediction);
  const loserSets = tennisPickedLoserSets(prediction);
  const sides = [
    { s: '1' as const, player: fixture.homeTeam },
    { s: '2' as const, player: fixture.awayTeam },
  ];
  const { actualHomeScore: home, actualAwayScore: away } = fixture;
  const resultLoserSets =
    fixture.finished && home != null && away != null ? Math.min(home, away) : null;
  const winnerName = sign === '1' ? fixture.homeTeam : sign === '2' ? fixture.awayTeam : null;
  return (
    <>
      <div
        className="md-signs md-survivor"
        role="group"
        aria-label={`Quién gana: ${fixture.homeTeam} o ${fixture.awayTeam}`}
      >
        {sides.map(({ s, player }) => {
          const isSelected = sign === s;
          const isResult = resultSign === s && (!watching || isSelected);
          return (
            <button
              key={s}
              type="button"
              disabled={locked}
              onClick={() => onPick(tennisPick(s, setsToWin, isSelected ? loserSets : null))}
              className={`md-sign-btn md-survivor-btn${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && resultSign && !isResult ? ' is-miss' : ''}`}
              aria-pressed={isSelected}
              aria-label={`Gana ${player}`}
            >
              <span className="md-survivor-team">{player}</span>
            </button>
          );
        })}
      </div>
      {sign && winnerName && (
        <div
          className="md-sets panel-in"
          role="group"
          aria-label={
            unit === 'Sets'
              ? `En cuántos sets gana ${winnerName}`
              : `Con qué resultado gana ${winnerName} la serie`
          }
        >
          <span className="md-sets-label">{unit}</span>
          {tennisLoserSets(setsToWin).map((lost) => {
            const isSelected = loserSets === lost;
            const isResult =
              resultSign === sign && resultLoserSets === lost && (!watching || isSelected);
            return (
              <button
                key={lost}
                type="button"
                disabled={locked}
                onClick={() => onPick(tennisPick(sign, setsToWin, isSelected ? null : lost))}
                className={`md-sign-btn${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}`}
                aria-pressed={isSelected}
                aria-label={`${winnerName} gana ${setsToWin}-${lost}`}
              >
                {setsToWin}-{lost}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

interface SurvivorPickProps {
  fixture: MatchdayFixture;
  sign: string;
  resultSign: MatchSign | null;
  locked: boolean;
  /** Es la elección de otra persona: en verde solo sale su acierto. */
  watching: boolean;
  options: SurvivorOptions;
}

/** Superviviente: un botón por equipo para elegir quién gana. Sin empate. */
function SurvivorPick({ fixture, sign, resultSign, locked, watching, options }: SurvivorPickProps) {
  const sides = [
    { s: '1' as const, team: fixture.homeTeam, teamId: fixture.homeTeamId },
    { s: '2' as const, team: fixture.awayTeam, teamId: fixture.awayTeamId },
  ];
  return (
    <div
      className="md-signs md-survivor"
      role="group"
      aria-label={`Elige quién gana: ${fixture.homeTeam} o ${fixture.awayTeam}`}
    >
      {sides.map(({ s, team, teamId }) => {
        const isSelected = sign === s;
        const usedIn = teamId != null ? options.usedTeams.get(teamId) : undefined;
        const isResult = resultSign === s && (!watching || isSelected);
        const disabled =
          locked || options.eliminated || options.pickClosed || (Boolean(usedIn) && !isSelected);
        return (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => options.onPick(fixture.matchId, s)}
            className={`md-sign-btn md-survivor-btn${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && resultSign && !isResult ? ' is-miss' : ''}`}
            aria-pressed={isSelected}
            aria-label={`Gana ${team}${usedIn && !isSelected ? `, usado en ${usedIn}` : ''}`}
            title={usedIn ? `Ya lo elegiste en ${usedIn}` : undefined}
          >
            <span className="md-survivor-team">{team}</span>
            {usedIn && !isSelected && <span className="md-survivor-used">{usedIn}</span>}
          </button>
        );
      })}
    </div>
  );
}
