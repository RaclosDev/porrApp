import Flag from '../Flag';
import { isLiveMatch } from '../../utils/homeMatches';
import { liveLabel } from '../../utils/matchday';
import { openStats } from '../../utils/navigation';
import type { Match, MatchRadar } from '../../types/api';
import InkStamp from '../InkStamp';

interface LiveMatchesPanelProps {
  liveMatches: Match[];
  matchRadar: MatchRadar | null | undefined;
  maxNext?: number;
  /** Botón a Sofascore; no aplica a equipos de competiciones personalizadas. */
  showStats?: boolean;
}

function LiveMatchesPanel({
  liveMatches,
  matchRadar,
  maxNext = 1,
  showStats = true,
}: LiveMatchesPanelProps) {
  const renderLiveMatch = (m: Match) => {
    const d = new Date(m.date ?? 0);
    const dateFormatted = `${d.getDate()}/${d.getMonth() + 1} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    const hasStarted = Boolean(m.date) && new Date() >= d;
    const isPlaceholder = (t: string | null | undefined) =>
      !t ||
      t.toLowerCase().includes('por definir') ||
      t.toLowerCase().includes('tbd') ||
      t.includes('º') ||
      t === '?';
    const showStatsButton =
      showStats && m.home && m.away && !isPlaceholder(m.home) && !isPlaceholder(m.away);

    return (
      <div key={m.id} className="last-match-card">
        <div className="last-match-date">
          {!m.date ? 'Sin fecha' : hasStarted ? liveLabel(m.displayClock) : dateFormatted}
        </div>
        <div className="last-match-teams my-auto mx-0">
          <div className="last-match-team">
            <Flag team={m.home} logo={m.homeLogo || m.homeTeamLogo} badge={m.homeFlag} />
            <span>{m.home}</span>
          </div>

          <div className="last-match-center flex flex-col items-center">
            {/* Una pelea de la UFC no tiene marcador. */}
            {hasStarted && !m.fight && m.homeScore !== null && m.awayScore !== null ? (
              <span className="last-match-score">
                {m.homeScore} - {m.awayScore}
              </span>
            ) : (
              <span className="text-[0.9em] text-muted font-bold">VS</span>
            )}
          </div>

          <div className="last-match-team away">
            <Flag team={m.away} logo={m.awayLogo || m.awayTeamLogo} badge={m.awayFlag} />
            <span>{m.away}</span>
          </div>
        </div>

        {showStatsButton && (
          <div className="text-center">
            <button
              className="glass-btn min-h-11 py-2.5 px-4.5 text-[0.9375rem] rounded-[8px]"
              onClick={() => openStats()}
            >
              Abrir Sofascore (fútbol)
            </button>
          </div>
        )}
      </div>
    );
  };

  const nextMatches = (matchRadar?.next || [])
    .filter((m) => !liveMatches.some((live) => live.id === m.id))
    .slice(0, maxNext);
  const hasLive = liveMatches && liveMatches.length > 0;
  const isActuallyLive = hasLive && liveMatches.some(isLiveMatch);

  if (!hasLive && nextMatches.length === 0) {
    return (
      <div
        className="paper-panel album-sheet w-full max-w-120 mt-0 mb-5 mx-auto p-6 text-center text-muted"
        role="status"
      >
        <p className="m-0 font-bold text-[color:var(--text-primary,_#fff)]">
          No hay próximos partidos
        </p>
        <p className="mt-2 mb-0 mx-0 text-[0.9375rem]">
          La competición puede haber terminado o el calendario todavía no estar disponible.
        </p>
      </div>
    );
  }

  return (
    <div className="paper-panel album-sheet w-full max-w-120 mt-0 mb-5 mx-auto flex flex-col gap-4">
      {hasLive && (
        <div className="flex flex-col gap-2">
          <div className="text-center">
            {isActuallyLive ? (
              <InkStamp>
                <span className="live-dot" aria-hidden="true" />
                En directo
              </InkStamp>
            ) : (
              <InkStamp tone="ink">A punto de empezar</InkStamp>
            )}
          </div>
          <div className="last-matches-grid grid-cols-[1fr] gap-2.5">
            {liveMatches.map((m) => renderLiveMatch(m))}
          </div>
        </div>
      )}

      {nextMatches.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="album-sheet-title">
            {nextMatches.length === 1 ? 'Próximo partido' : 'Próximos partidos'}
          </h3>
          <div className="last-matches-grid grid-cols-[1fr] gap-2.5">
            {nextMatches.map((m) => renderLiveMatch(m))}
          </div>
        </div>
      )}
    </div>
  );
}

export default LiveMatchesPanel;
