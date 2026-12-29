import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { Pencil, Play } from 'lucide-react';
import toast from 'react-hot-toast';
import type { PokerPayout, PokerSession } from '../../services/endpoints/poker';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useCloseWhen } from '../../hooks/useCloseWhen';
import { celebrate } from '../../utils/celebrate';
import { scrollToTop } from '../../utils/scrollToTop';
import { dismissUndoToasts } from '../../utils/undoToast';
import AnimatedNumber from '../AnimatedNumber';
import PokerClockTools from './live/PokerClockTools';
import PokerFinishForm from './live/PokerFinishForm';
import PokerLivePrizes from './live/PokerLivePrizes';
import PokerLiveRoster from './live/PokerLiveRoster';
import PokerSeats from './live/PokerSeats';
import PokerWinnerCard from './live/PokerWinnerCard';
import WallBlinds from './live/WallBlinds';
import { clearFinish, loadFinish, reopenedAt, sameStop, saveFinish } from './live/finishDraft';
import { buyTimersOf, closingStandings } from './live/liveTable';
import type { SendCommand } from './live/liveTypes';
import { useFinalStacks } from './live/useFinalStacks';
import { MILESTONE_TOAST, usePokerMilestones } from './live/usePokerMilestones';
import { blindParts, blinds, wallChars } from './live/wallText';
import { BagIcon, BulletIcon } from './PokerBadges';
import PokerCloseDialog from './PokerCloseDialog';
import PokerFreeTable from './PokerFreeTable';
import PokerMusicPanel from './PokerMusicPanel';
import { draftFromSettings, draftValid, prizeCommand, type PrizeDraft } from './PokerPrizeShares';
import PokerTv, { AUDIO_DELAY, CRUPIER_ACTION } from './PokerTv';
import {
  chipsRounded,
  clockAt,
  eurosRounded,
  levelHeading,
  playLevelNumber,
  timeLabel,
} from './pokerFormat';
import {
  DEFAULT_ROUNDING_CENTS,
  POINTS_FOR_PLAYING,
  entryCount,
  pointsByEntries,
} from './pokerPayouts';
import { usePokerAlerts } from './usePokerAlerts';

type Closing = 'stacks' | 'chop' | 'winner';

interface Props {
  /** Liga del torneo; con ella se activa la cola de música. */
  leagueId?: string | number;
  session: PokerSession;
  owner: boolean;
  busy: boolean;
  serverNow: number;
  receivedAt: number;
  onCommand: SendCommand;
  lastWinnerIds?: number[];
  /** Abre la edición del torneo en juego (ajustes y jugadores); solo para quien organiza. */
  onEdit?: () => void;
  /** Lo que va bajo la mesa en juego (como apuntar a alguien tarde); se oculta al finalizar. */
  children?: ReactNode;
}

export default function PokerLive({
  leagueId,
  session,
  owner,
  busy,
  serverNow,
  receivedAt,
  onCommand,
  lastWinnerIds = [],
  onEdit,
  children,
}: Props) {
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  /** «Finalizar torneo» a medias antes de recargar. */
  const [saved] = useState(() => (owner ? loadFinish(session) : null));
  const [finishing, setFinishing] = useState(saved !== null);
  /** Al finalizar se paró el reloj, que iba en marcha: si se arrepienten, sigue. */
  const [stopped, setStopped] = useState(saved?.stopped ?? false);
  /** Dónde quedó parado: si otro móvil lo toca entretanto, manda lo suyo. */
  const [paused, setPaused] = useState(saved?.paused ?? null);
  /** «Atrás» mientras se guardaba algo: se vuelve a la mesa en cuanto termine. */
  const [leaving, setLeaving] = useState(false);
  const [prizeDraft, setPrizeDraft] = useState<PrizeDraft | null>(null);
  /** Cierre pendiente de confirmar: con las fichas de los que siguen o con un único ganador. */
  const [reviewing, setReviewing] = useState<{ by: Closing; table: string } | null>(null);
  // En las partidas caseras casi nunca se cuentan las fichas: por defecto se reparte sin contarlas.
  const [countChips, setCountChips] = useState(
    () => saved?.countChips ?? session.entries.some((entry) => entry.finalChips != null),
  );
  const [now, setNow] = useState(() => Date.now());
  const [tv, setTv] = useState(false);
  const { levels, rebuy, addOn, startingChips } = session.settings;
  const { prizesByEntries, pointsByEntries: keepsPoints } = session.settings;
  // Los puntos van según entradas aunque el dinero se haya cambiado a mano.
  const byEntries = Boolean(prizesByEntries || keepsPoints);
  const eliminated = new Set(session.eliminations);
  const active = session.entries.filter((entry) => !eliminated.has(entry.playerId));
  const winner = active.length === 1 ? active[0] : null;
  const clock =
    session.clock && clockAt(session.clock, levels, serverNow + Math.max(0, now - receivedAt));
  // Recién empezado, el reloj espera parado a que la mesa se siente: aún no se ha jugado nada.
  const waiting = Boolean(
    clock &&
    clock.endsAt === null &&
    clock.level === 0 &&
    levels[0] &&
    clock.remainingMs >= levels[0].minutes * 60_000,
  );
  const chipsInPlay = session.entries.reduce(
    (sum, entry) =>
      sum + startingChips + entry.rebuys * (rebuy?.chips ?? 0) + entry.addOns * (addOn?.chips ?? 0),
    0,
  );

  const averageChips = active.length ? Math.round(chipsInPlay / active.length) : 0;
  usePokerMilestones(session.id, active.length, session.prizes.length);

  // Cae el penúltimo: el ganador y «Cerrar torneo» están arriba y quien lo apunta, abajo en la lista. Solo
  // sube a quien lo ha apuntado, no a quien mira desde otro móvil.
  const eliminating = useRef(false);
  const sendFromRoster: SendCommand = (action, ...rest) => {
    eliminating.current = action === 'ELIMINATE';
    return onCommand(action, ...rest).then((saved) => {
      if (!saved) eliminating.current = false;
      return saved;
    });
  };
  useEffect(() => {
    if (active.length === 1 && eliminating.current) scrollToTop();
    eliminating.current = false;
  }, [active.length]);

  const { soundOn, toggleSound, alert } = usePokerAlerts({
    running: Boolean(clock && clock.endsAt !== null && !winner),
    level: clock ? clock.level : null,
    onBreak: clock ? levels[clock.level]?.big === 0 : false,
    remainingMs: clock ? clock.remainingMs : null,
    entries: session.entries,
    eliminations: session.eliminations,
    tv,
  });

  useEffect(() => {
    if (session.clock?.endsAt == null || winner) return;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [session.clock?.endsAt, winner]);

  const buyTimers = buyTimersOf(clock, session.settings);
  const stacks = useFinalStacks(active, chipsInPlay, saved?.stacks);

  /** Quién sigue, quién ha caído y, si se cuentan, sus fichas: el reparto solo vale para esta mesa. */
  const tableOf = (by: Closing) =>
    JSON.stringify([
      active.map((entry) => entry.playerId),
      session.eliminations,
      by === 'stacks' && [stacks.valid, stacks.final],
    ]);
  const moved = reviewing !== null && reviewing.table !== tableOf(reviewing.by);
  const closing = moved || !reviewing ? null : reviewing.by;
  const review = (by: Closing) => {
    // En el móvil, los avisos de la mesa taparían «Cerrar y guardar».
    dismissUndoToasts();
    toast.dismiss(MILESTONE_TOAST);
    setReviewing({ by, table: tableOf(by) });
  };
  useCloseWhen(moved, 'La mesa ha cambiado: revisa el reparto', () => setReviewing(null));

  async function confirmClose(draft: PrizeDraft, payouts: PokerPayout[]) {
    const stacksClose = closing === 'stacks';
    // El diálogo se cierra solo si el torneo se ha cerrado: si falla, el reparto sigue ahí.
    const closed = await onCommand('CLOSE', undefined, {
      ...(stacksClose && { finalStacks: stacks.final }),
      // Unas cantidades fijas que ya no caben no se reenvían: vale lo que se ha ajustado a cada uno.
      ...(draftValid(draft, session.potCents) && prizeCommand(draft)),
      payouts,
    });
    if (closed) {
      clearFinish(session.id);
      setReviewing(null);
      // Papelitos desde el cromo del ganador (O6) si el torneo lo gana una sola persona.
      const top = stacksClose ? Math.max(...stacks.final.map((stack) => stack.chips)) : null;
      const alone =
        winner ??
        (top !== null && stacks.final.filter((stack) => stack.chips === top).length === 1);
      if (alone) {
        celebrate({
          key: `poker-winner-${session.id}`,
          from: document.querySelector('.poker-winner .sticker'),
        });
      }
    }
  }

  const closeDialog =
    closing === 'chop'
      ? {
          title: '¿Finalizar el torneo?',
          message:
            'Los que siguen en la mesa comparten el primer puesto y se reparten sus premios y puntos. Puedes ajustar el reparto antes de confirmar.',
          confirmLabel: 'Finalizar y guardar',
          counted: false,
          standings: closingStandings(
            session,
            active.map((entry) => ({ entry, chips: 0 })),
            true,
          ),
        }
      : closing === 'stacks'
        ? {
            title: '¿Finalizar el torneo?',
            message:
              'Se guardarán las fichas y la clasificación final. Los empates compartirán puesto y los premios correspondientes. Puedes ajustar el reparto antes de confirmar.',
            confirmLabel: 'Finalizar y guardar',
            counted: true,
            standings: closingStandings(
              session,
              active.map((entry, index) => ({ entry, chips: stacks.final[index].chips })),
              true,
            ),
          }
        : closing === 'winner' && winner
          ? {
              title: '¿Cerrar el torneo?',
              message: `${winner.name} quedará en primer puesto. Los resultados y premios se guardarán en el histórico. Puedes ajustar el reparto antes de confirmar.`,
              confirmLabel: 'Cerrar y guardar',
              counted: true,
              standings: closingStandings(session, [{ entry: winner, chips: 0 }], false),
            }
          : null;

  /** Al finalizar se aparta la mesa: el reloj queda en pausa y solo se ven los pasos del cierre. */
  const finishView = owner && finishing && !winner;

  // Al pararse el reloj se apunta dónde.
  useEffect(() => {
    if (finishView && !paused && session.clock?.endsAt === null) setPaused(session.clock);
  }, [finishView, paused, session.clock]);
  const { typed } = stacks;
  const reopened = reopenedAt(session);
  useEffect(() => {
    if (finishView)
      saveFinish(session.id, { stopped, paused, countChips, stacks: typed, reopened });
  }, [finishView, session.id, stopped, paused, countChips, typed, reopened]);

  function startFinishing() {
    setSelectedPlayerId(null);
    setFinishing(true);
    setPaused(null);
    const running = Boolean(clock && clock.endsAt !== null);
    setStopped(running);
    if (running) void onCommand('PAUSE').then((done) => done || setStopped(false));
  }

  function backToTable() {
    // Mientras se guarda algo, reanudar no saldría.
    if (busy) return setLeaving(true);
    clearFinish(session.id);
    setFinishing(false);
    // Recién parado, puede que aún no se haya apuntado dónde.
    if (stopped && sameStop(session.clock, paused ?? session.clock)) void onCommand('RESUME');
  }
  useEffect(() => {
    if (!leaving || busy) return;
    setLeaving(false);
    if (finishView) backToTable();
    // Lo demás cambia en cada render; basta con que termine lo que se guardaba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, busy]);
  useBackToClose(backToTable, finishView);

  return (
    <>
      {closeDialog && (
        <PokerCloseDialog
          {...closeDialog}
          pot={session.potCents}
          initial={draftFromSettings(session.settings, session.prizes)}
          step={session.settings.roundingCents ?? DEFAULT_ROUNDING_CENTS}
          pactPoints={session.settings.pactPoints ?? 'EQUAL'}
          prizePoints={
            byEntries
              ? (session.placePoints ??
                pointsByEntries(entryCount(session.entries), session.prizes.length))
              : session.settings.prizePoints
          }
          forPlaying={byEntries ? POINTS_FOR_PLAYING : 0}
          busy={busy}
          onCancel={() => setReviewing(null)}
          onConfirm={(draft, payouts) => void confirmClose(draft, payouts)}
        />
      )}
      <PokerFreeTable
        className="poker-next-card poker-live-card"
        corner={
          owner && onEdit && !winner && !finishView ? (
            <button
              type="button"
              className="poker-corner-btn"
              aria-label="Editar el torneo"
              title="Editar el torneo"
              disabled={busy}
              onClick={onEdit}
            >
              <Pencil size={18} strokeWidth={2.25} aria-hidden="true" />
            </button>
          ) : undefined
        }
        heading={
          winner ? (
            'Torneo listo para cerrar'
          ) : finishView ? (
            'Finalizando el torneo'
          ) : clock ? (
            <>
              <span className="sr-only">Torneo en juego:</span>
              <span className="poker-wall-time" role="timer" aria-label="Tiempo restante del nivel">
                {timeLabel(clock.remainingMs)}
              </span>
              <span className="poker-wall-time-label">
                {clock.remainingMs === 0
                  ? 'Último nivel completado'
                  : waiting
                    ? 'Esperando a la mesa'
                    : clock.endsAt === null
                      ? 'Reloj en pausa'
                      : 'Tiempo restante'}
              </span>
            </>
          ) : (
            'Torneo en juego'
          )
        }
        title={null}
        sides={
          clock && !winner && !finishView
            ? [
                <dl key="level" className="poker-wall-metric">
                  <dt>{levelHeading(levels, clock.level)}</dt>
                  <WallBlinds level={levels[clock.level]} />
                  {levels[clock.level + 1] && (
                    <WallBlinds
                      level={levels[clock.level + 1]}
                      className="poker-wall-metric-next"
                    />
                  )}
                </dl>,
                <dl key="seated" className="poker-wall-metric">
                  <dt>En mesa</dt>
                  {/* Del mismo tamaño que las ciegas de al lado. */}
                  <dd
                    style={
                      {
                        '--wall-chars': wallChars(
                          ...blindParts(levels[clock.level]),
                          `${active.length} / ${session.entries.length}`,
                        ),
                      } as CSSProperties
                    }
                  >
                    <AnimatedNumber value={active.length} /> /{' '}
                    <AnimatedNumber value={session.entries.length} />
                  </dd>
                </dl>,
              ]
            : undefined
        }
        asleep={Boolean(clock && !winner && levels[clock.level]?.big === 0)}
        cue={
          alert && !tv
            ? { id: alert.id, action: CRUPIER_ACTION[alert.kind], audioDelay: AUDIO_DELAY }
            : null
        }
        paused={tv}
      >
        {!winner && !finishView && buyTimers.length > 0 && (
          <ul className="poker-buy-timers">
            {buyTimers.map((timer) => (
              <li
                key={timer.key}
                aria-label={`${timer.label}: quedan ${timeLabel(timer.ms)}`}
                title={`${timer.label}: quedan ${timeLabel(timer.ms)}`}
              >
                {timer.icons.includes('bullet') && <BulletIcon />}
                {timer.icons.includes('bag') && <BagIcon />}
                <span aria-hidden="true">{timeLabel(timer.ms)}</span>
              </li>
            ))}
          </ul>
        )}
        {winner ? (
          <PokerWinnerCard
            winner={winner}
            prizeCents={session.prizes[0]}
            owner={owner}
            busy={busy}
            onClose={() => review('winner')}
          />
        ) : finishView ? (
          <ol className="poker-finish-steps" aria-label="Pasos para finalizar">
            <li className={closing ? 'is-done' : 'is-current'}>
              <strong>Reparto</strong>
            </li>
            <li className={closing ? 'is-current' : undefined}>
              <strong>Premios y puntos</strong>
            </li>
            <li>
              <strong>Pagos</strong>
            </li>
          </ol>
        ) : (
          clock && (
            <>
              <div className="poker-clock">
                <p className="sr-only" aria-live="polite">
                  {levels[clock.level].big === 0
                    ? `Descanso tras el nivel ${playLevelNumber(levels, clock.level)}`
                    : `${levelHeading(levels, clock.level)}: ${blinds(levels[clock.level])}`}
                </p>
                <div className="poker-progress" aria-hidden="true">
                  <span
                    style={{
                      transform: `scaleX(${Math.min(1, clock.remainingMs / (levels[clock.level].minutes * 60_000))})`,
                    }}
                  />
                </div>
              </div>
              {waiting &&
                (owner ? (
                  <div className="poker-actions poker-clock-start">
                    <button
                      type="button"
                      className="glass-btn primary-btn"
                      disabled={busy}
                      onClick={() => void onCommand('RESUME')}
                    >
                      <Play size={18} aria-hidden="true" />
                      Arrancar el reloj
                    </button>
                    <p>Cuando todo el mundo esté sentado. Hasta entonces no corre el tiempo.</p>
                  </div>
                ) : (
                  <p className="poker-clock-wait">El reloj arranca cuando la mesa esté lista.</p>
                ))}
              <PokerClockTools
                clock={clock}
                levelCount={levels.length}
                waiting={waiting}
                owner={owner}
                busy={busy}
                soundOn={soundOn}
                toggleSound={toggleSound}
                onTv={() => {
                  // Arriba, el aviso taparía «Cerrar».
                  dismissUndoToasts();
                  setTv(true);
                }}
                onFinish={startFinishing}
                onCommand={onCommand}
              />
              {tv && (
                <PokerTv
                  clock={clock}
                  levels={levels}
                  playersLeft={active.length}
                  playersTotal={session.entries.length}
                  averageChips={averageChips}
                  potCents={session.potCents}
                  buyTimers={buyTimers}
                  leagueId={leagueId}
                  alert={alert}
                  onClose={() => setTv(false)}
                />
              )}
            </>
          )
        )}
        {!winner && !finishView && (
          <PokerSeats
            session={session}
            clock={clock}
            lastWinnerIds={lastWinnerIds}
            selectedPlayerId={selectedPlayerId}
            onSelect={setSelectedPlayerId}
            onCommand={onCommand}
          />
        )}
        <dl className="poker-felt-metrics">
          {(!clock || winner || finishView) && (
            <div>
              <dt>En mesa</dt>
              <dd>
                <AnimatedNumber value={active.length} /> /{' '}
                <AnimatedNumber value={session.entries.length} />
              </dd>
            </div>
          )}
          <div>
            <dt>Media de fichas</dt>
            <dd>
              <AnimatedNumber value={averageChips} format={chipsRounded} />
            </dd>
          </div>
          <div>
            <dt>Bote</dt>
            <dd>
              <AnimatedNumber value={session.potCents} format={eurosRounded} />
            </dd>
          </div>
        </dl>
      </PokerFreeTable>

      {leagueId !== undefined && !finishView && <PokerMusicPanel leagueId={leagueId} />}

      {finishView && (
        <PokerFinishForm
          active={active}
          chipsInPlay={chipsInPlay}
          stacks={stacks}
          countChips={countChips}
          onCountChips={setCountChips}
          busy={busy}
          onReview={() => review(countChips ? 'stacks' : 'chop')}
          onBack={backToTable}
        />
      )}

      {!finishView && (
        <div className="poker-live-grid">
          <PokerLiveRoster
            session={session}
            clock={clock}
            active={active}
            decided={winner !== null}
            onCommand={sendFromRoster}
            onActed={() => setSelectedPlayerId(null)}
          />
          <PokerLivePrizes
            session={session}
            winner={winner}
            owner={owner}
            busy={busy}
            draft={prizeDraft}
            onDraft={setPrizeDraft}
            onCommand={onCommand}
          />
        </div>
      )}
      {!finishView && children}
    </>
  );
}
