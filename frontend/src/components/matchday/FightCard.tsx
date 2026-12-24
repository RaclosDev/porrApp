import { pointsUnit } from '../../utils/points';
import AnimatedNumber from '../AnimatedNumber';
import { CalendarDays, Users } from 'lucide-react';
import type { FightMethod, MatchdayFixture, MatchVoters } from '../../types/api';
import {
  formatMatchDate,
  isLiveFixture,
  withFightPick,
  type DraftPrediction,
} from '../../utils/matchday';
import {
  FIGHT_METHOD_LABELS,
  boutBilling,
  fightOutcomes,
  segmentLabel,
  weightClassLabel,
} from '../../utils/fights';
import FocusPick from './FocusPick';
import { watchedPrediction } from './watchedPick';
import { FightBadge, FightJudgesLine, FightResultLine, FightTitleTag } from '../fight/FightResult';

interface FightCardProps {
  fixture: MatchdayFixture;
  prediction: DraftPrediction;
  /** La pelea o la liga están cerradas. */
  locked: boolean;
  onPick: (matchId: number, pick: DraftPrediction) => void;
  /** Sin él no sale el botón de ver las predicciones de la liga (la demo de la portada). */
  onShowFriends?: (fixture: MatchdayFixture) => void;
  /** Lo elegido no ha podido llegar al servidor: sin red o con el guardado fallido. */
  notSent?: boolean;
  /** Persona a la que se está mirando: sale lo suyo y nada mío, y no se puede tocar. */
  focus?: { userId: number; name: string };
  /** Quién ha elegido a cada uno; solo llega con la pelea cerrada. */
  voters?: MatchVoters;
}

const METHODS: FightMethod[] = ['KO_TKO', 'SUBMISSION', 'DECISION'];

/**
 * Pelea de una velada de la UFC: se elige quién gana y, si se quiere, cómo (KO/TKO, sumisión o
 * decisión) y en qué asalto acaba un KO/TKO o una sumisión. Al acabar muestra el resultado y los puntos.
 */
export default function FightCard({
  fixture,
  prediction: own,
  locked: closed,
  onPick,
  onShowFriends,
  notSent = false,
  focus,
  voters,
}: FightCardProps) {
  const fight = fixture.fight!;
  const prediction = focus ? watchedPrediction(voters, focus.userId) : own;
  const locked = closed || focus !== undefined;
  const cancelled = fixture.status === 'CANCELLED';
  const fightName = `${fixture.homeTeam} vs. ${fixture.awayTeam}`;
  const sign = prediction.sign === '1' || prediction.sign === '2' ? prediction.sign : null;
  const method = (prediction.method || '') as FightMethod | '';
  const round = prediction.round || '';
  const rounds = Array.from({ length: fight.scheduledRounds ?? 3 }, (_, i) => String(i + 1));
  const finish = method === 'KO_TKO' || method === 'SUBMISSION';
  const points = fixture.pointsAwarded;
  const scored = points != null && points > 0;
  const inPlay = fixture.status === 'LIVE' || fixture.status === 'PAUSED';
  const showPoints =
    !cancelled && (fixture.finished || inPlay) && (points != null || fixture.finished);
  const corners = [
    {
      s: '1' as const,
      name: fixture.homeTeam,
      photo: fixture.homeTeamLogo,
      record: fight.homeRecord,
    },
    {
      s: '2' as const,
      name: fixture.awayTeam,
      photo: fixture.awayTeamLogo,
      record: fight.awayRecord,
    },
  ];
  const methodHit = fixture.finished && method !== '' && fight.resultMethod === method;
  const outcomes = cancelled ? null : fightOutcomes(fight, fixture.finished);

  const pick = (nextSign: '1' | '2', nextMethod: FightMethod | '' = method, nextRound = round) =>
    onPick(fixture.matchId, withFightPick(nextSign, nextMethod, nextRound));

  return (
    <div
      id={`partido-${fixture.matchId}`}
      className={`md-match md-fight${locked ? ' is-locked' : ''}`}
    >
      <div className="md-match-top">
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays size={12} aria-hidden="true" />
          {formatMatchDate(fixture.matchDate)}
          {!closed && fixture.lockAt && fixture.lockAt !== fixture.matchDate && (
            <span className="md-lock-at">· Cierra {formatMatchDate(fixture.lockAt)}</span>
          )}
        </span>
        <div className="md-match-status-actions">
          {onShowFriends && (
            <button
              type="button"
              className="md-friends-btn"
              onClick={() => onShowFriends(fixture)}
              aria-label={`Ver predicciones de ${fightName}`}
              title="Ver predicciones de la liga"
            >
              <Users size={15} aria-hidden="true" />
            </button>
          )}
          {cancelled ? (
            <span className="md-badge is-cancelled">Cancelada</span>
          ) : fixture.finished ? (
            <span className="md-badge is-finished">Final</span>
          ) : isLiveFixture(fixture) ? (
            <span className="md-badge is-live">
              <span className="live-dot" aria-hidden="true" />
              En juego
            </span>
          ) : fixture.awaitingTeams ? (
            <span className="md-badge is-pending">Por definir</span>
          ) : closed ? (
            <span className="md-badge is-locked" title={fixture.lockReason ?? undefined}>
              Cerrado
            </span>
          ) : (
            <span className={`md-badge ${notSent && !focus ? 'is-unsent' : 'is-open'}`}>
              {notSent && !focus ? 'Sin enviar' : 'Abierto'}
            </span>
          )}
        </div>
      </div>

      <p className="md-fight-meta">
        <strong>{boutBilling(fight) ?? segmentLabel(fight.segment)}</strong>
        <FightTitleTag fight={fight} />
        {fight.weightClass && <span>{weightClassLabel(fight.weightClass)}</span>}
        {fight.scheduledRounds && <span>{fight.scheduledRounds} asaltos</span>}
      </p>

      <div
        className="md-signs md-survivor md-fight-corners"
        role="group"
        aria-label={`Quién gana ${fightName}`}
      >
        {corners.map(({ s, name, photo, record }) => {
          const isSelected = sign === s;
          const isResult = fixture.finished && fight.winner === s && (!focus || isSelected);
          return (
            <button
              key={s}
              type="button"
              disabled={locked}
              onClick={() => pick(s)}
              className={`md-sign-btn md-survivor-btn md-fight-corner${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && fixture.finished && !isResult ? ' is-miss' : ''}`}
              aria-pressed={isSelected}
              aria-label={`Gana ${name}${record ? ` (${record})` : ''}${isResult ? ', ganador' : ''}`}
            >
              {outcomes && <FightBadge outcome={s === '1' ? outcomes.home : outcomes.away} />}
              {photo ? (
                <img className="md-fight-photo" src={photo} alt="" loading="lazy" />
              ) : (
                <span className="md-fight-photo" aria-hidden="true" />
              )}
              <span className="md-survivor-team">{name}</span>
              {record && <span className="md-fight-record">{record}</span>}
            </button>
          );
        })}
      </div>

      {sign && !cancelled && (
        <>
          <p className="md-fight-label" id={`fight-method-${fixture.matchId}`}>
            Método {/* Con la pelea cerrada ya no se elige: el aviso sobra. */}
            {!locked && <span className="md-fight-optional">(opcional, suma más)</span>}
          </p>
          <div
            className="md-signs md-fight-options"
            role="group"
            aria-labelledby={`fight-method-${fixture.matchId}`}
          >
            {METHODS.map((m) => {
              const isSelected = method === m;
              const isResult =
                fixture.finished && fight.resultMethod === m && (!focus || isSelected);
              return (
                <button
                  key={m}
                  type="button"
                  disabled={locked}
                  onClick={() => pick(sign, isSelected ? '' : m, isSelected ? '' : round)}
                  className={`md-sign-btn${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && fixture.finished && !isResult ? ' is-miss' : ''}`}
                  aria-pressed={isSelected}
                >
                  {FIGHT_METHOD_LABELS[m]}
                </button>
              );
            })}
          </div>
          {finish && (
            <>
              <p className="md-fight-label" id={`fight-round-${fixture.matchId}`}>
                Asalto {!locked && <span className="md-fight-optional">(opcional)</span>}
              </p>
              <div
                className="md-signs md-fight-options md-fight-rounds"
                role="group"
                aria-labelledby={`fight-round-${fixture.matchId}`}
                style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(0, 1fr))` }}
              >
                {rounds.map((r) => {
                  const isSelected = round === r;
                  const isResult =
                    methodHit && String(fight.resultRound) === r && (!focus || isSelected);
                  return (
                    <button
                      key={r}
                      type="button"
                      disabled={locked}
                      onClick={() => pick(sign, method, isSelected ? '' : r)}
                      className={`md-sign-btn${isSelected ? ' is-active' : ''}${isResult ? ' is-result' : ''}${isSelected && methodHit && !isResult ? ' is-miss' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={`Asalto ${r}`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {cancelled || (fixture.awaitingTeams && !fixture.finished) ? (
        <p className="md-fight-result">{fixture.lockReason}</p>
      ) : (
        fixture.finished && (
          <>
            <FightResultLine fight={fight} className="md-fight-outcome" />
            <FightJudgesLine fight={fight} />
          </>
        )
      )}

      {focus && (
        <FocusPick
          name={focus.name}
          fixture={fixture}
          locked={closed}
          voters={voters}
          pick={
            sign === '1'
              ? `gana ${fixture.homeTeam}`
              : sign === '2'
                ? `gana ${fixture.awayTeam}`
                : null
          }
          hit={fixture.finished && fight.winner ? sign === fight.winner : null}
        />
      )}

      {showPoints && !focus && (
        <div
          className={`mt-2.5 py-2 px-3 rounded-[8px] flex items-center justify-between gap-2 text-[0.875rem] ${scored ? 'bg-[rgba(21,_128,_61,_0.08)] bg-none' : 'bg-[rgb(var(--ink-rgb)/0.04)] bg-none'} ${scored ? 'border border-[var(--hit)]' : 'border border-line'}`}
        >
          <span className={`${scored ? 'text-[var(--hit)]' : 'text-muted'}`}>
            {fixture.finished ? (scored ? '✓ ' : '✗ ') : 'Provisional · '}
            {points == null
              ? 'Sin predicción'
              : fixture.scoringDetails || (scored ? 'Predicción acertada' : 'Fallada')}
          </span>
          <span
            className={`font-extrabold text-[0.9375rem] shrink-0 ${scored ? 'text-[var(--hit)]' : 'text-muted'}`}
          >
            <AnimatedNumber
              value={scored ? (points ?? 0) : 0}
              format={(n) => `${scored ? '+' : ''}${Math.round(n)} ${pointsUnit(Math.round(n))}`}
            />
          </span>
        </div>
      )}
    </div>
  );
}
