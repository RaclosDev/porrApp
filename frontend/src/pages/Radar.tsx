import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import Tabs from '../components/Tabs';
import { finishedLabel } from '../utils/matchday';
import { isLiveMatch } from '../utils/homeMatches';
import { useState } from 'react';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { useActiveLeague, useLeagueMatches, useMatchRadar } from '../context/leagueData';
import { openStats } from '../utils/navigation';
import Flag from '../components/Flag';
import type { Match, MatchRadar } from '../types/api';
import { fightOutcomes } from '../utils/fights';
import { FightBadge, FightResultLine } from '../components/fight/FightResult';

type Kind = 'live' | 'next' | 'last';
type Tab = 'next' | 'last';

const pad = (value: number) => value.toString().padStart(2, '0');
const timeOf = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** «Hoy», «Mañana», «Ayer» o el día con su fecha («Sábado, 7 nov»). */
export function dayLabel(date: Date, now = new Date()) {
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startOf(date) - startOf(now)) / 86_400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  const label = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1).replace('.', '');
}

/** Partidos agrupados por día, en el orden en que llegan. */
function byDay(matches: Match[]) {
  const groups: { key: string; label: string; matches: Match[] }[] = [];
  for (const match of matches) {
    const date = new Date(match.date ?? 0);
    const key = dayKey(date);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.matches.push(match);
    else groups.push({ key, label: dayLabel(date), matches: [match] });
  }
  return groups;
}

const hasScore = (m: Match) => m.homeScore !== null && m.awayScore !== null;

function MatchRow({ match, kind }: { match: Match; kind: Kind }) {
  const date = new Date(match.date ?? 0);
  const started = kind === 'live' && date <= new Date();
  // Una pelea de la UFC no tiene marcador: cada luchador lleva su W o L.
  const fight = kind === 'last' ? fightOutcomes(match.fight, match.finished) : null;
  const showScore = !match.fight && (kind === 'last' || (kind === 'live' && hasScore(match)));
  const home = match.homeScore ?? 0;
  const away = match.awayScore ?? 0;
  const outcome = (side: 'home' | 'away') => {
    if (fight) {
      const mark = fight[side];
      return mark === 'W' ? ' is-winner' : mark === 'L' ? ' is-loser' : '';
    }
    if (match.fight || kind !== 'last' || home === away) return '';
    return (side === 'home') === home > away ? ' is-winner' : ' is-loser';
  };

  const status =
    kind === 'last'
      ? finishedLabel(match.displayClock)
      : started
        ? match.displayClock || 'En juego'
        : timeOf(date);

  return (
    <li className={`radar-match${started ? ' is-live' : ''}`}>
      <span className="radar-match-status">{status}</span>
      <span className="radar-match-teams">
        <span className={`radar-match-team${outcome('home')}`}>
          <span className="radar-match-crest">
            <Flag team={match.home} logo={match.homeLogo || match.homeTeamLogo} />
          </span>
          <span className="radar-match-name">{match.home}</span>
          {showScore && <span className="radar-match-score">{match.homeScore}</span>}
          {fight && <FightBadge outcome={fight.home} size="sm" />}
        </span>
        <span className={`radar-match-team${outcome('away')}`}>
          <span className="radar-match-crest">
            <Flag team={match.away} logo={match.awayLogo || match.awayTeamLogo} />
          </span>
          <span className="radar-match-name">{match.away}</span>
          {showScore && <span className="radar-match-score">{match.awayScore}</span>}
          {fight && <FightBadge outcome={fight.away} size="sm" />}
        </span>
        {fight && <FightResultLine fight={match.fight} className="radar-match-fight" as="span" />}
      </span>
    </li>
  );
}

function MatchDays({ matches, kind }: { matches: Match[]; kind: Kind }) {
  return byDay(matches).map((group) => (
    <section key={group.key} className="radar-day" aria-label={group.label}>
      <h2 className="radar-day-title">{group.label}</h2>
      <ul className="radar-day-list">
        {group.matches.map((match) => (
          <MatchRow key={match.id} match={match} kind={kind} />
        ))}
      </ul>
    </section>
  ));
}

/** Partidos en directo, próximos y últimos resultados de la competición. */
function Radar() {
  const { loading } = useLeagueMatches();
  const { activeGroupCustomCompetition } = useActiveLeague();
  const { matchRadar, loadingMatchRadar, matchRadarError, retryMatchRadar } = useMatchRadar();
  if (loading || loadingMatchRadar) return <PaperLoading label="Cargando partidos" />;
  // Sin respuesta no se sabe si hay partidos: se dice que ha fallado, no que no hay ninguno.
  if (matchRadarError)
    return <LoadError message="No se pudieron cargar los partidos." onRetry={retryMatchRadar} />;
  return <RadarView matchRadar={matchRadar} hasStats={!activeGroupCustomCompetition} />;
}

export function RadarView({
  matchRadar,
  hasStats = true,
}: {
  matchRadar: MatchRadar | null | undefined;
  /** Una competición propia no está en Sofascore. */
  hasStats?: boolean;
}) {
  // Con la competición acabada, «Próximos» estaría vacío: se abre en lo que sí hay.
  const [activeTab, setActiveTab] = useState<Tab>(() =>
    !matchRadar?.next?.length && matchRadar?.last?.length ? 'last' : 'next',
  );
  // Próximos y Resultados entran por el lado hacia el que se cambia de pestaña (T09).
  const tabSlide = useSlideDirection(activeTab === 'next' ? 0 : 1);

  const liveMatches = matchRadar?.live || [];
  const lastMatches = (matchRadar?.last || []).slice(0, 10);
  const nextMatches = (matchRadar?.next || []).slice(0, 10);
  const isActuallyLive = liveMatches.some(isLiveMatch);
  // Ya es su hora y aún no hay marcador: cada fila dice «En juego», el rótulo también.
  const hasStarted = liveMatches.some((match) => new Date(match.date ?? '') <= new Date());

  const columns: { tab: Tab; title: string; matches: Match[]; empty: string }[] = [
    {
      tab: 'next',
      title: 'Próximos',
      matches: nextMatches,
      empty: 'Nada programado todavía.',
    },
    {
      tab: 'last',
      title: 'Resultados',
      matches: lastMatches,
      empty: 'Aún no hay resultados.',
    },
  ];

  return (
    <section id="view-radar" className="view-section active block paper-panel album-sheet">
      <h1 className="m-0 mb-4 poster-title">Partidos</h1>

      <div className="radar">
        {liveMatches.length > 0 && (
          <div className="radar-block radar-live">
            <h2 className="radar-block-title">
              {isActuallyLive && <span className="radar-live-dot" aria-hidden="true" />}
              {isActuallyLive ? 'En directo' : hasStarted ? 'En juego' : 'A punto de comenzar'}
            </h2>
            <ul className="radar-day-list">
              {liveMatches.map((match) => (
                <MatchRow key={match.id} match={match} kind="live" />
              ))}
            </ul>
          </div>
        )}

        <Tabs
          className="hide-on-desktop"
          aria-label="Partidos"
          fill
          idPrefix="radar-tab"
          panelId={(tab) => `radar-panel-${tab}`}
          items={columns.map(({ tab, title }) => ({ id: tab, label: title }))}
          value={activeTab}
          onChange={setActiveTab}
        />

        <div className="radar-columns">
          {columns.map(({ tab, title, matches, empty }) => (
            <div
              key={tab}
              id={`radar-panel-${tab}`}
              role="tabpanel"
              aria-labelledby={`radar-tab-${tab}`}
              className={`radar-block${activeTab === tab ? ' is-active' : ''} ${tabSlide}`}
            >
              <h2 className="radar-block-title radar-column-title">{title}</h2>
              {matches.length === 0 ? (
                <p className="radar-empty">{empty}</p>
              ) : (
                <MatchDays matches={matches} kind={tab} />
              )}
            </div>
          ))}
        </div>

        {hasStats && (
          <button type="button" className="radar-stats-link" onClick={() => openStats()}>
            Estadísticas en Sofascore
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M7 17L17 7M9 7h8v8"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>
    </section>
  );
}

export default Radar;
