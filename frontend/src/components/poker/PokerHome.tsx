import LoadError from '../LoadError';
import { UserPlus } from 'lucide-react';
import { useMemo } from 'react';
import { confirmAction } from '../../utils/confirmAction';
import { ignoreDoubleTap } from '../../utils/ignoreDoubleTap';
import AnimatedNumber from '../AnimatedNumber';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import { Link } from 'react-router-dom';
import type { PokerLeagueData, PokerSession } from '../../services/endpoints/poker';
import { BadgedAvatar, lastWinnerIds } from './PokerBadges';
import PokerFreeTable from './PokerFreeTable';
import PokerHands from './PokerHands';
import WhoAmI from '../league/WhoAmI';
import { RosterAvatar, RosterName } from '../RosterFaces';
import RosterPodium from '../RosterPodium';
import PokerPlaceChip from './PokerPlaceChip';
import PokerWhen from './PokerWhen';
import {
  euros,
  eurosRounded,
  lastClosedSession,
  maxEntries,
  shortDate,
  pokerStandings,
  standingLabel,
  tournamentDate,
  pokerHallOfFame,
} from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';
import HallBadge from './HallBadge';
import PokerSessionTabs, {
  MAX_OPEN_SESSIONS,
  pokerNewSessionLink,
  pokerTableLink,
} from './PokerSessionTabs';

export default function PokerHome({
  league,
  current,
  sessions,
  loading,
  busy,
  onAttend,
  onClaim,
  onRetry,
  onInvite,
  onInviteTournament,
}: {
  league: PokerLeagueData;
  /** Torneo abierto que se muestra; con varios, el elegido en las pestañas. */
  current: PokerSession | null;
  sessions: PokerSession[] | undefined;
  loading: boolean;
  busy: boolean;
  /** Apunta o desapunta al jugador sin salir de inicio. */
  onAttend: (session: PokerSession, attending: boolean) => void;
  /** Dice qué invitado era, o que es nuevo. */
  onClaim?: (playerId: number) => void;
  onRetry: () => void;
  onInvite: () => void;
  /** Comparte el enlace que apunta directamente a ese torneo. */
  onInviteTournament: (session: PokerSession) => void;
}) {
  const upcoming = league.upcoming ?? (current ? [current] : []);
  // Al cambiar de torneo en las pestañas, las caras entran desde el lado al que se ha ido.
  const slide = useSlideDirection(upcoming.findIndex((session) => session.id === current?.id));
  const live = Boolean(current && current.startedAt !== null);
  const attending = current?.entries.some((entry) => entry.playerId === league.myPlayerId);
  const eliminated = new Set(current?.eliminations);
  const seated = current?.entries.filter((entry) => !eliminated.has(entry.playerId)) ?? [];
  // Con uno solo en pie ya hay ganador y solo falta cerrar.
  const decided = eliminated.size > 0 && seated.length <= 1;
  const latest = lastClosedSession(sessions);
  // Si hay empate en cabeza salen todos, primero quien más neto se llevó.
  const champions = (latest?.results ?? [])
    .filter((result) => result.place === 1)
    .sort((a, b) => b.prizeCents - b.paidCents - (a.prizeCents - a.paidCents));
  /** El de ahora en la liga, como en el podio; quien ya no está, el de aquel torneo. */
  const nameNow = ({ playerId, name }: { playerId: number; name: string }) =>
    league.players.find(({ id }) => id === playerId)?.name ?? name;
  // Con quien ya se ha compartido mesa no se puede ser.
  const rivals = new Set(
    [...(sessions ?? []), ...upcoming]
      .filter((session) => session.startedAt !== null)
      .map((session) => session.entries.map((entry) => entry.playerId))
      .filter((ids) => league.myPlayerId !== null && ids.includes(league.myPlayerId))
      .flat(),
  );
  async function claim(playerId: number) {
    const guest = league.players.find(({ id }) => id === playerId);
    if (playerId !== league.myPlayerId && guest) {
      const played = (sessions ?? []).filter(({ results }) =>
        results.some((result) => result.playerId === playerId),
      );
      const sure = await confirmAction({
        title: `¿Eres ${guest.name}?`,
        message: played.length
          ? `Te quedas con sus torneos (${played.length}): el último, ${shortDate(played[0].date)}.`
          : 'Aún no tiene torneos cerrados.',
        confirmLabel: `Soy ${guest.name}`,
        tone: 'neutral',
      });
      if (!sure) return;
    }
    onClaim?.(playerId);
  }
  const podium = pokerStandings(sessions ?? [], league.players).slice(0, 3);
  const crowned = lastWinnerIds(sessions);
  // Un adelanto del Hall of Fame: cuatro títulos con quien los lleva.
  const titles = useMemo(
    () => pokerHallOfFame(sessions ?? [], { players: league.players }),
    [sessions, league.players],
  );

  const results =
    sessions?.length === 0 ? (
      <FirstSteps
        invited={league.players.length > 1}
        scheduled={Boolean(current)}
        owner={league.owner}
        onInvite={onInvite}
      />
    ) : sessions ? (
      <div className="home-dashboard-sidebar">
        <section className="paper-panel album-sheet poker-panel">
          <header className="home-list-header">
            <h2>Último torneo</h2>
            {latest && (
              <Link className="home-link-btn" to={pokerRoutes.history.to}>
                Ver histórico
              </Link>
            )}
          </header>
          {latest ? (
            <div className="poker-champion">
              {champions.length > 0 && (
                <span className="poker-champion-faces">
                  {champions.map((champion) => (
                    <RosterAvatar
                      key={champion.playerId}
                      playerId={champion.playerId}
                      name={nameNow(champion)}
                      size={champions.length > 1 ? 48 : 64}
                      zoomable
                      named
                    />
                  ))}
                </span>
              )}
              <div>
                {champions.length > 0 && (
                  <p className="poker-champion-name">
                    {champions.length > 1 ? 'Ganaron ' : 'Ganó '}
                    {champions.map((champion, index) => (
                      <span key={champion.playerId}>
                        {index > 0 && (index === champions.length - 1 ? ' y ' : ', ')}
                        <RosterName playerId={champion.playerId} name={nameNow(champion)}>
                          <strong>{nameNow(champion)}</strong>
                        </RosterName>
                      </span>
                    ))}
                  </p>
                )}
                <p className="poker-note first-letter:uppercase">{tournamentDate(latest.date)}</p>
                <p className="poker-note">
                  {latest.results.length} jugadores · {euros(latest.potCents)} de bote
                </p>
              </div>
            </div>
          ) : (
            <p className="poker-note">Todavía no se ha cerrado ningún torneo.</p>
          )}
        </section>
        <section className="paper-panel album-sheet poker-panel">
          <header className="home-list-header">
            <h2>Podio de la liga</h2>
            {podium.length > 0 && (
              <Link className="home-link-btn" to={pokerRoutes.statistics.to}>
                Ver estadísticas
              </Link>
            )}
          </header>
          {podium.length > 0 ? (
            <RosterPodium
              label="Podio de la liga por puntos"
              places={podium.map((row) => ({
                playerId: row.playerId,
                place: row.rank,
                name: row.name,
                value: standingLabel(row),
              }))}
            />
          ) : (
            <p className="poker-note">El podio se estrenará con los primeros resultados.</p>
          )}
        </section>
        {titles.length > 0 && (
          <section className="paper-panel album-sheet poker-panel hall-teaser">
            <header className="home-list-header">
              <h2>Salón de la fama</h2>
              <Link className="home-link-btn" to={pokerRoutes.hallOfFame.to}>
                Ver todos
              </Link>
            </header>
            <ul className="hall-teaser-list">
              {titles.slice(0, 4).map((title) => (
                <li key={title.id}>
                  <Link className="hall-teaser-item" to={pokerRoutes.hallOfFame.to}>
                    <HallBadge id={title.id} size={52} />
                    <span className="hall-teaser-name">{title.name}</span>
                    <span className="hall-teaser-holder">{title.podium[0].name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    ) : (
      <section className="paper-panel album-sheet poker-panel">
        <h2>Resultados de la liga</h2>
        {loading ? (
          <p className="poker-note" role="status">
            Cargando los resultados…
          </p>
        ) : (
          <LoadError message="No se pudieron cargar los resultados." onRetry={onRetry} />
        )}
      </section>
    );

  return (
    <div className="home-dashboard-grid poker-home-grid">
      {current ? (
        <div className="poker-next-column">
          <PokerFreeTable
            className="poker-next-card"
            heading={
              <>
                <span className="sr-only">{live ? 'Torneo en juego:' : 'Próximo torneo:'}</span>{' '}
                <PokerWhen date={current.date} time={current.time} />
              </>
            }
            title={null}
            sides={[
              <dl key="players" className="poker-wall-metric">
                <dt>{live ? 'En mesa' : 'Confirmados'}</dt>
                <dd>
                  <AnimatedNumber value={seated.length} />
                </dd>
              </dl>,
              <dl key="money" className="poker-wall-metric">
                <dt>{live ? 'Bote' : 'Entrada'}</dt>
                <dd>
                  {live ? (
                    <AnimatedNumber value={current.potCents} format={eurosRounded} />
                  ) : (
                    euros(current.settings.buyInCents)
                  )}
                </dd>
              </dl>,
            ]}
          >
            <p className="marker-ink poker-state">
              {live ? 'En juego' : attending ? 'Asistencia confirmada' : 'Inscripciones abiertas'}
            </p>
            {current.place && <PokerPlaceChip place={current.place} />}
            <PokerSessionTabs
              sessions={upcoming}
              selectedId={current.id}
              myPlayerId={league.myPlayerId}
            />
            <div className="poker-next-actions">
              {!live && league.myPlayerId !== null && (
                <button
                  type="button"
                  className={attending ? 'glass-btn' : 'glass-btn primary-btn'}
                  disabled={busy || (!attending && current.entries.length >= maxEntries(league))}
                  onClick={(event) => {
                    ignoreDoubleTap(event);
                    onAttend(current, !attending);
                  }}
                >
                  {attending ? 'Desapuntarme' : 'Apuntarme al torneo'}
                </button>
              )}
              {/* Quien llega tarde entra con la mesa ya en juego: paga la entrada y recibe las fichas iniciales. */}
              {live && !decided && league.myPlayerId !== null && !attending && (
                <button
                  type="button"
                  className="glass-btn primary-btn"
                  disabled={busy || current.entries.length >= maxEntries(league)}
                  onClick={() => onAttend(current, true)}
                >
                  Unirme al torneo en curso
                </button>
              )}
              <Link
                className={
                  (live && (attending || league.myPlayerId === null)) ||
                  (!live && league.myPlayerId === null)
                    ? 'glass-btn primary-btn'
                    : 'glass-btn'
                }
                to={pokerTableLink(current)}
              >
                Ir a la mesa
              </Link>
              <button
                type="button"
                className="glass-btn poker-next-invite"
                onClick={() => onInviteTournament(current)}
              >
                <UserPlus size={15} strokeWidth={2.25} aria-hidden="true" />
                Invitar al torneo
              </button>
            </div>
            {seated.length > 0 && (
              <ul
                key={current.id}
                className={`poker-faces ${slide}`}
                aria-label={live ? 'En mesa' : 'Confirmados'}
              >
                {seated.map((entry) => (
                  <li key={entry.playerId}>
                    <BadgedAvatar
                      playerId={entry.playerId}
                      name={entry.name}
                      size={40}
                      rebuys={live ? entry.rebuys : 0}
                      addOns={live ? entry.addOns : 0}
                      crowned={crowned.includes(entry.playerId)}
                      zoomable
                    />
                    <RosterName playerId={entry.playerId} name={entry.name} />
                  </li>
                ))}
              </ul>
            )}
          </PokerFreeTable>
          {league.owner && upcoming.length < MAX_OPEN_SESSIONS && (
            <Link className="glass-btn poker-schedule-another" to={pokerNewSessionLink}>
              Programar otro torneo
            </Link>
          )}
        </div>
      ) : (
        <PokerFreeTable heading="Próximo torneo">
          {league.owner ? (
            <Link to={pokerNewSessionLink} className="glass-btn primary-btn poker-empty-cta">
              Preparar torneo
            </Link>
          ) : (
            <p className="poker-empty-text">
              Cuando se programe el próximo, podrás apuntarte aquí.
            </p>
          )}
        </PokerFreeTable>
      )}

      {league.canSayWho && onClaim ? (
        <div className="poker-home-side">
          <WhoAmI
            free={league.players.filter((player) => player.guest && !rivals.has(player.id))}
            mine={league.myPlayerId}
            busy={busy}
            note="Elige tu jugador para seguir con sus torneos."
            onChoose={(playerId) => void claim(playerId)}
          />
          {results}
        </div>
      ) : (
        results
      )}
      <PokerHands />
      <p className="poker-note poker-legal-note">
        PorrApp solo lleva las cuentas.{' '}
        <Link to="/aviso-legal" className="underline">
          Aviso legal
        </Link>
      </p>
    </div>
  );
}

/** Hasta cerrar el primer torneo, en vez de tarjetas vacías: qué falta para estrenar la liga. */
function FirstSteps({
  invited,
  scheduled,
  owner,
  onInvite,
}: {
  invited: boolean;
  scheduled: boolean;
  owner: boolean;
  onInvite: () => void;
}) {
  const steps = [
    {
      done: invited,
      title: 'Invita a la gente',
      text: 'Con el QR, el código o el enlace.',
      action: (
        <button type="button" className="glass-btn" onClick={onInvite}>
          Invitar
        </button>
      ),
    },
    {
      done: scheduled,
      title: 'Prepara el primer torneo',
      text: owner ? 'Fecha, entrada, fichas y ciegas.' : 'Lo programa quien organiza la liga.',
      action:
        owner && !scheduled ? (
          <Link className="glass-btn" to={pokerRoutes.table.to}>
            Preparar
          </Link>
        ) : null,
    },
    {
      done: false,
      title: 'Juega y cierra el torneo',
      text: 'El histórico, el podio y las estadísticas se llenan solos.',
      action: null,
    },
  ];
  return (
    <section className="paper-panel album-sheet poker-panel">
      <header className="home-list-header">
        <h2>Primeros pasos</h2>
      </header>
      <ol className="poker-todo">
        {steps.map((step, index) => (
          <li key={step.title} className={step.done ? 'is-done' : undefined}>
            <span className="poker-todo-mark" aria-hidden="true">
              {step.done ? '✓' : index + 1}
            </span>
            <div className="poker-todo-text">
              <p className="poker-todo-title">
                {step.title}
                {step.done && <span className="sr-only"> (hecho)</span>}
              </p>
              <p className="poker-note">{step.text}</p>
            </div>
            {step.action}
          </li>
        ))}
      </ol>
    </section>
  );
}
