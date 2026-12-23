import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pause, PencilLine, Play } from 'lucide-react';
import {
  type PokerAction,
  type PokerCommandExtra,
  type PokerLeagueData,
  type PokerSession,
} from '../../services/endpoints/poker';
import PokerEditLog from './PokerEditLog';
import PokerEditOrder from './PokerEditOrder';
import PokerLivePlayers from './PokerLivePlayers';
import { levelHeading, timeLabel } from './pokerFormat';
import { withClock, type PokerPreview } from './pokerOptimistic';

type Tab = 'players' | 'clock' | 'rules' | 'log';

const TABS: { id: Tab; label: string }[] = [
  { id: 'players', label: 'Jugadores' },
  { id: 'clock', label: 'Reloj' },
  { id: 'rules', label: 'Reglas' },
  { id: 'log', label: 'Cambios' },
];

export type PokerEditCommand = (
  action: PokerAction,
  playerId?: number,
  extra?: PokerCommandExtra,
  preview?: PokerPreview,
) => Promise<boolean>;

interface Props {
  league: PokerLeagueData;
  session: PokerSession;
  busy: boolean;
  /** Envía un cambio de la mesa (altas y bajas de jugadores). */
  change: (request: () => Promise<PokerLeagueData>, preview?: PokerPreview) => Promise<boolean>;
  /** Lanza una orden de edición; cada una se guarda al momento. */
  edit: PokerEditCommand;
  onClose: () => void;
  /** El formulario de reglas de siempre, que ya trae su propio «Guardar cambios». */
  rules: ReactNode;
}

/**
 * Modo edición de la mesa en juego para el organizador y la administración: jugadores (recompras,
 * add-ons, cambios y bajas), reloj y reglas. Las correcciones no respetan cortes ni límites.
 */
export default function PokerEditMode({
  league,
  session,
  busy,
  change,
  edit,
  onClose,
  rules,
}: Props) {
  const [tab, setTab] = useState<Tab>('players');
  return (
    <section className="paper-panel album-sheet poker-panel poker-edit">
      <p className="poker-edit-banner" role="status">
        <PencilLine size={18} strokeWidth={2} aria-hidden="true" />
        Modo edición: los cambios no respetan cortes ni límites
      </p>
      <div className="poker-edit-tabs" role="tablist" aria-label="Qué editar">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`poker-edit-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="poker-edit-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="poker-edit-panel" role="tabpanel" aria-labelledby={`poker-edit-tab-${tab}`}>
        {tab === 'players' && (
          <>
            <PokerLivePlayers
              editor
              league={league}
              session={session}
              busy={busy}
              change={change}
              edit={edit}
            />
            <PokerEditOrder session={session} busy={busy} edit={edit} />
          </>
        )}
        {tab === 'clock' && <ClockEditor session={session} busy={busy} edit={edit} />}
        {tab === 'rules' && rules}
        {tab === 'log' && <PokerEditLog edits={session.edits ?? []} />}
        {/* Las reglas llevan sus propios botones de guardar y volver. */}
        {tab !== 'rules' && (
          <div className="poker-actions">
            <button type="button" className="glass-btn" onClick={onClose}>
              Terminar edición
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function ClockEditor({
  session,
  busy,
  edit,
}: {
  session: PokerSession;
  busy: boolean;
  edit: PokerEditCommand;
}) {
  const clock = session.clock;
  const levels = session.settings.levels;
  if (!clock) return <p>El reloj aún no ha arrancado.</p>;
  const running = clock.endsAt !== null;
  const durationOf = (index: number) => levels[index].minutes * 60_000;
  const goTo = (level: number) =>
    edit(
      'SET_CLOCK',
      undefined,
      { level, remainingMs: durationOf(level) },
      withClock(session.id, level, durationOf(level)),
    );
  return (
    <fieldset className="poker-edit-clock">
      <legend>Reloj</legend>
      <div className="poker-edit-level">
        <button
          type="button"
          className="glass-btn"
          aria-label="Nivel anterior"
          disabled={busy || clock.level === 0}
          onClick={() => void goTo(clock.level - 1)}
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span aria-live="polite">
          <strong>{levelHeading(levels, clock.level)}</strong>
          <small>
            {levels[clock.level].big === 0
              ? `Descanso de ${levels[clock.level].minutes} min`
              : `Ciegas ${levels[clock.level].small} / ${levels[clock.level].big}`}
          </small>
        </span>
        <button
          type="button"
          className="glass-btn"
          aria-label="Nivel siguiente"
          disabled={busy || clock.level >= levels.length - 1}
          onClick={() => void goTo(clock.level + 1)}
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <RemainingTime
        // Con otro nivel o un tiempo nuevo del servidor, los campos vuelven a partir de él.
        key={`${session.revision}-${clock.level}`}
        remainingMs={clock.remainingMs}
        maxMinutes={levels[clock.level].minutes}
        busy={busy}
        onApply={(remainingMs) =>
          edit(
            'SET_CLOCK',
            undefined,
            { level: clock.level, remainingMs },
            withClock(session.id, clock.level, remainingMs),
          )
        }
      />
      <div className="poker-actions">
        <button
          type="button"
          className="glass-btn"
          disabled={busy || (!running && clock.remainingMs === 0)}
          onClick={() => void edit(running ? 'PAUSE' : 'RESUME')}
        >
          {running ? (
            <>
              <Pause size={16} aria-hidden="true" /> Pausar
            </>
          ) : (
            <>
              <Play size={16} aria-hidden="true" /> Reanudar
            </>
          )}
        </button>
      </div>
    </fieldset>
  );
}

function RemainingTime({
  remainingMs,
  maxMinutes,
  busy,
  onApply,
}: {
  remainingMs: number;
  /** Lo que dura el nivel: el reloj no puede pasar de ahí. */
  maxMinutes: number;
  busy: boolean;
  onApply: (remainingMs: number) => Promise<boolean>;
}) {
  const [minutes, setMinutes] = useState(() => timeLabel(remainingMs).split(':')[0]);
  const [seconds, setSeconds] = useState(() => timeLabel(remainingMs).split(':')[1]);
  const total = (Number(minutes) * 60 + Number(seconds)) * 1000;
  const valid = minutes !== '' && seconds !== '' && Number.isInteger(total / 1000) && total >= 1000;
  const tooLong = valid && total > maxMinutes * 60_000;
  return (
    <div className="poker-edit-time">
      <label>
        Minutos
        <input
          type="number"
          inputMode="numeric"
          className="glass-input"
          min={0}
          max={999}
          value={minutes}
          onChange={(event) => setMinutes(event.currentTarget.value)}
        />
      </label>
      <label>
        Segundos
        <input
          type="number"
          inputMode="numeric"
          className="glass-input"
          min={0}
          max={59}
          value={seconds}
          onChange={(event) => setSeconds(event.currentTarget.value)}
        />
      </label>
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={busy || !valid || tooLong}
        onClick={() => void onApply(total)}
      >
        Fijar tiempo
      </button>
      {tooLong && (
        <p className="poker-note" role="alert">
          Este nivel dura {maxMinutes} min como máximo.
        </p>
      )}
    </div>
  );
}
