import { Flag, Maximize, Pause, Play, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import type { LiveClock, SendCommand } from './liveTypes';

interface Props {
  clock: LiveClock;
  levelCount: number;
  /** El reloj aún no ha arrancado. */
  waiting: boolean;
  owner: boolean;
  busy: boolean;
  soundOn: boolean;
  toggleSound: () => void;
  onTv: () => void;
  onFinish: () => void;
  onCommand: SendCommand;
}

/** Botones del reloj: sonido y pantalla completa para todos; pausa, nivel y cierre para quien organiza. */
export default function PokerClockTools({
  clock,
  levelCount,
  waiting,
  owner,
  busy,
  soundOn,
  toggleSound,
  onTv,
  onFinish,
  onCommand,
}: Props) {
  return (
    <div className="poker-clock-tools">
      <button
        type="button"
        className="poker-tool"
        aria-pressed={soundOn}
        aria-label={soundOn ? 'Sonido activado' : 'Sonido silenciado'}
        title={soundOn ? 'Sonido activado' : 'Sonido silenciado'}
        onClick={toggleSound}
      >
        <span className="poker-tool-icon icon-swap">
          {soundOn ? (
            <Volume2 key="on" aria-hidden="true" />
          ) : (
            <VolumeX key="off" aria-hidden="true" />
          )}
        </span>
        <span className="poker-tool-label" aria-hidden="true">
          Sonido
        </span>
      </button>
      <button type="button" className="poker-tool" aria-haspopup="dialog" onClick={() => onTv()}>
        <span className="poker-tool-icon">
          <Maximize aria-hidden="true" />
        </span>
        <span className="poker-tool-label">Pantalla completa</span>
      </button>
      {owner && (
        <>
          {/* Antes de empezar, el botón de arrancar es el grande del reloj. */}
          {!waiting && (
            <button
              type="button"
              className={clock.endsAt === null ? 'poker-tool is-primary' : 'poker-tool'}
              disabled={busy || clock.remainingMs === 0}
              onClick={(event) => {
                ignoreDoubleTap(event);
                void onCommand(clock.endsAt === null ? 'RESUME' : 'PAUSE');
              }}
            >
              <span className="poker-tool-icon icon-swap">
                {clock.endsAt === null ? (
                  <Play key="play" aria-hidden="true" />
                ) : (
                  <Pause key="pause" aria-hidden="true" />
                )}
              </span>
              <span className="poker-tool-label">
                {clock.endsAt === null ? 'Reanudar' : 'Pausar'}
              </span>
            </button>
          )}
          <button
            type="button"
            className="poker-tool"
            disabled={busy || clock.level + 1 >= levelCount}
            onClick={(event) => {
              ignoreDoubleTap(event);
              void onCommand('NEXT_LEVEL');
            }}
          >
            <span className="poker-tool-icon">
              <SkipForward aria-hidden="true" />
            </span>
            <span className="poker-tool-label">Siguiente nivel</span>
          </button>
          <button type="button" className="poker-tool" disabled={busy} onClick={onFinish}>
            <span className="poker-tool-icon">
              <Flag aria-hidden="true" />
            </span>
            <span className="poker-tool-label">Finalizar torneo</span>
          </button>
        </>
      )}
    </div>
  );
}
