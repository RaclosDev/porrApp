import { useNavigate } from 'react-router-dom';
import type { LeagueHomeData } from '../../../hooks/useLeagueHomeData';
import type { Match, MatchVoter, MatchVoters } from '../../../types/api';
import { matchDayLabel } from '../../../utils/matchday';
import ManageCompetitionLink from '../../league/ManageCompetitionLink';
import LoadError from '../../LoadError';
import RoundParticipants from '../../voters/RoundParticipants';
import MatchCard from './MatchCard';
import PanelHeader from './PanelHeader';
import { useResultsFirst } from './useResultsFirst';

const blockName = (match: Match) => (match.finished ? 'Resultados' : 'Por jugar');

/** Sin votos (o mientras llegan) no hay lista que abrir. */
const hasVotes = (voters: MatchVoters | undefined) =>
  Boolean(voters && (voters.home.length || voters.draw.length || voters.away.length));

/** Los partidos que tocan, con quién ha votado cada signo en los ya empezados. */
export default function MatchesPanel({
  groupId,
  matches,
  byRounds,
  voters,
  participants,
  twoWay,
  onShowVoters,
  failed,
  onRetry,
}: {
  groupId: string;
  matches: LeagueHomeData['matches'];
  /** La liga va por jornadas: la cabecera guarda sitio para quién ya ha predicho. */
  byRounds: boolean;
  voters: Map<number, MatchVoters>;
  /** Quién ya ha hecho su predicción en la jornada. */
  participants: MatchVoter[];
  twoWay: boolean;
  onShowVoters: (match: Match) => void;
  failed: boolean;
  onRetry: () => void;
}) {
  const navigate = useNavigate();
  const [resultsFirst, toggleOrder] = useResultsFirst(groupId);
  const flipped = matches.flipped ?? [];
  // Un partido jugado sin fecha se nombra por su ronda.
  const dayOf = (match: Match) => matches.undatedRounds?.get(match.id) ?? matchDayLabel(match.date);
  const shownMatches = flipped.length > 0 && resultsFirst ? flipped : matches.items;
  return (
    <div className="home-matches flat-panel flex flex-col min-w-0">
      <PanelHeader
        title={matches.title}
        onSeeAll={() => navigate(matches.allTo)}
        reserveExtra={byRounds}
        action={
          flipped.length > 0 ? (
            <button type="button" className="home-hero-pill-btn shrink-0" onClick={toggleOrder}>
              {/* Los dos rótulos ocupan el mismo hueco: la píldora no cambia de ancho. */}
              <span className="home-hero-pill is-swap">
                {['Por jugar', 'Resultados'].map((label) => {
                  const current = label === blockName(shownMatches[shownMatches.length - 1]);
                  return (
                    <span key={label} aria-hidden={!current} className={current ? '' : 'is-off'}>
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
          <div key={match.id || match.home + match.away} className="contents">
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
            {(index === 0 ||
              shownMatches[index - 1].finished !== match.finished ||
              dayOf(shownMatches[index - 1]) !== dayOf(match)) && (
              <h3 className="match-day">{dayOf(match)}</h3>
            )}
            <MatchCard
              match={match}
              // Empezado el partido, la tarjeta enseña quién eligió cada opción; antes, lleva a
              // hacer tu predicción (las de los demás siguen ocultas hasta el pitido inicial).
              action={
                hasVotes(voters.get(match.id)) ? 'ver quién ha elegido cada opción' : matches.action
              }
              onOpen={() => {
                if (hasVotes(voters.get(match.id))) return onShowVoters(match);
                // Un adelantado o un aplazado de otra jornada abre la suya, no la actual.
                const round =
                  matches.earlyRounds?.get(match.id) ??
                  matches.lateRounds?.get(match.id) ??
                  matches.round;
                // Por jugar, Jornadas se coloca en ese partido.
                const at = { group: groupId, round, match: match.finished ? undefined : match.id };
                void navigate(matches.to, round ? { state: at } : undefined);
              }}
              voters={voters.get(match.id)}
              onShowVoters={onShowVoters}
              twoWay={twoWay}
              lateRound={matches.lateRounds?.get(match.id)}
              earlyRound={matches.earlyRounds?.get(match.id)}
            />
          </div>
        ))
      ) : failed ? (
        <LoadError message="No se pudieron cargar los partidos." onRetry={onRetry} />
      ) : (
        <div className="py-6 text-center text-muted text-[0.875rem]">
          <p className="m-0">{matches.empty}</p>
          <ManageCompetitionLink
            className="home-status-cta"
            label={matches.undated ? 'Poner fecha' : undefined}
          />
        </div>
      )}
    </div>
  );
}
