import Flag from '../Flag';
import AnimatedNumber from '../AnimatedNumber';
import { serverNow } from '../../services/serverClock';
import type { MatchStats } from '../../types/api';
import { realSign, signShares, type Sign } from '../../utils/matchdayStats';

const SIGN_STYLE: Record<Sign, { bar: string; label: string }> = {
  '1': { bar: 'bg-cyan', label: 'Gana local' },
  X: { bar: 'bg-[#94a3b8]', label: 'Empate' },
  '2': { bar: 'bg-gold', label: 'Gana visitante' },
};

const kickoff = (value: string | null) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/** Con margen se cierra, y se ve, antes de empezar. */
const hasStarted = (value: string | null) =>
  !value || Date.parse(value) <= (serverNow() ?? Date.now());

/** Con letra grande no caben a los lados del marcador: pasan debajo, y si tampoco, uno bajo otro. */
function Team({ name, logo }: { name: string; logo: string | null }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center @max-[16rem]:min-w-min">
      <Flag team={name} logo={logo} style={{ width: 24, height: 24 }} />
      <span className="text-[0.875rem] font-semibold leading-tight text-main">{name}</span>
    </span>
  );
}

/**
 * Cómo ha pronosticado la liga un partido: reparto 1X2, marcadores más repetidos y aciertos. Con `twoWay`
 * se elige quién gana, sin empate: dos columnas con el nombre de cada uno.
 */
export default function MatchStatsCard({
  match,
  members,
  twoWay = false,
  fight = false,
  survivor = false,
}: {
  match: MatchStats;
  members: number;
  twoWay?: boolean;
  /** Una pelea no tiene marcador. */
  fight?: boolean;
  /** En superviviente un empate puede valer: los aciertos no son los signos. */
  survivor?: boolean;
}) {
  const shares = signShares(match).filter((s) => !twoWay || s.sign !== 'X');
  const labelOf = (sign: Sign) =>
    twoWay ? (sign === '1' ? match.homeTeam : match.awayTeam) : SIGN_STYLE[sign].label;
  const real = realSign(match);
  const hasScore = match.homeScore != null && match.awayScore != null;
  const status = match.finished
    ? 'Terminado'
    : match.live
      ? 'En juego'
      : hasStarted(match.matchDate)
        ? 'Empezado'
        : 'Cerrado';
  const when = kickoff(match.matchDate);

  return (
    <article
      aria-label={`${match.homeTeam} contra ${match.awayTeam}`}
      className="min-w-0 insight-card p-3.5"
    >
      <div className="@container">
        <div className="flex items-center gap-2 @max-[16rem]:flex-wrap @max-[16rem]:justify-center">
          <Team name={match.homeTeam} logo={match.homeTeamLogo} />
          <span className="shrink-0 @max-[16rem]:order-first @max-[16rem]:mx-[20%] rounded-[8px] bg-[rgb(var(--ink-rgb)/0.06)] px-2.5 py-1 text-[1rem] font-extrabold tabular-nums text-main">
            {hasScore && !fight ? `${match.homeScore} - ${match.awayScore}` : 'vs'}
          </span>
          <Team name={match.awayTeam} logo={match.awayTeamLogo} />
        </div>
      </div>
      <p className="mt-1.5 mb-3 text-center text-[0.8125rem] text-muted">
        <span className={match.live ? 'font-bold text-[var(--miss)]' : 'font-semibold'}>
          {status}
        </span>
        {when ? ` · ${when}` : ''} · {match.predictions}/{members}
        <span className="sr-only"> predicciones</span>
      </p>

      <div
        className="flex h-3 overflow-hidden rounded-full bg-[rgb(var(--ink-rgb)/0.08)]"
        aria-hidden="true"
      >
        {shares.map((s) =>
          s.percent > 0 ? (
            <span
              key={s.sign}
              className={`${SIGN_STYLE[s.sign].bar} grow-bar h-full`}
              style={{ width: `${s.percent}%` }}
            />
          ) : null,
        )}
      </div>
      <ul
        className={`m-0 mt-2 grid list-none gap-1.5 p-0 text-center ${twoWay ? 'grid-cols-2' : 'grid-cols-3'}`}
      >
        {shares.map((s) => {
          const isReal = real === s.sign;
          return (
            <li
              key={s.sign}
              className={`rounded-[8px] px-1 py-1.5 ${isReal ? 'bg-[rgba(22,101,52,0.1)] ring-1 ring-[rgba(22,101,52,0.4)]' : ''}`}
            >
              <span className="block text-[0.9375rem] font-extrabold tabular-nums text-main">
                <AnimatedNumber
                  value={s.percent}
                  format={(n) => `${twoWay ? '' : `${s.sign} · `}${Math.round(n)}\u00a0%`}
                />
              </span>
              <span
                className={`block text-[0.75rem] ${isReal ? 'text-[var(--hit)]' : 'text-muted'}`}
              >
                {labelOf(s.sign)}
                {isReal && '\u00a0✓'}
              </span>
              <span className="sr-only">
                {s.count} {s.count === 1 ? 'predicción' : 'predicciones'}
                {isReal ? ', es el resultado' : ''}
              </span>
            </li>
          );
        })}
      </ul>

      {match.topScores.length > 0 && (
        <div className="mt-3">
          <p className="m-0 mb-1.5 text-[0.8125rem] font-semibold text-muted">Más repetidos</p>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {match.topScores.map((s) => {
              const exact =
                match.finished && s.home === match.homeScore && s.away === match.awayScore;
              return (
                <li
                  key={`${s.home}-${s.away}`}
                  className={`rounded-full border px-3 py-1 text-[0.875rem] tabular-nums ${exact ? 'border-[rgba(22,101,52,0.5)] bg-[rgba(22,101,52,0.1)] text-[var(--hit)]' : 'border-line text-main'}`}
                >
                  <strong>
                    {s.home}-{s.away}
                  </strong>{' '}
                  <span className={exact ? '' : 'text-muted'}>× {s.count}</span>
                  {exact && <span className="sr-only"> (resultado exacto)</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!survivor && match.exactHits != null && match.signHits != null && (
        <p className="mt-3 mb-0 border-t border-line pt-2.5 text-[0.875rem] text-muted">
          {(!twoWay || match.topScores.length > 0) && (
            <>
              Exacto <strong className="text-main">{match.exactHits}</strong> ·{' '}
            </>
          )}
          {twoWay ? 'Aciertan' : 'Signo'} <strong className="text-main">{match.signHits}</strong>
        </p>
      )}
    </article>
  );
}
