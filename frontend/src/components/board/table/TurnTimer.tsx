import { useEffect, useRef, useState } from 'react';
import TableDialog from './TableDialog';

/** Un pitido corto: en el iPhone no hay vibración y nadie mira la pantalla cuando se acaba el tiempo. */
function beep() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    tone.frequency.value = 660;
    tone.connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.6);
    tone.onended = () => void audio.close();
  } catch {
    // Sin sonido, queda el aviso en pantalla.
  }
  navigator.vibrate?.([200, 100, 200]);
}

/** El turno de un equipo: el tiempo que le queda y sus aciertos, que luego se suman a la ronda. */
export default function TurnTimer({
  seconds,
  name,
  onDone,
  onClose,
}: {
  seconds: number;
  name: string;
  onDone: (hits: number) => void;
  onClose: () => void;
}) {
  const [left, setLeft] = useState(seconds);
  const [running, setRunning] = useState(false);
  const [hits, setHits] = useState(0);
  const remaining = useRef(seconds);
  useEffect(() => {
    if (!running) return;
    // Contra el reloj y no a golpe de segundo: con la pantalla cargada, un intervalo se retrasa.
    const end = Date.now() + remaining.current * 1000;
    const tick = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      remaining.current = next;
      setLeft(next);
      if (next > 0) return;
      setRunning(false);
      beep();
    }, 200);
    return () => window.clearInterval(tick);
  }, [running]);
  const started = left < seconds || running;
  return (
    <TableDialog title={name} onClose={running ? undefined : onClose}>
      <p className={`turn-left${left <= 5 ? ' is-close' : ''}`} role="timer">
        {left === 0 ? '¡Tiempo!' : left}
      </p>
      <p className="turn-hits" aria-live="polite">
        {hits} {Math.abs(hits) === 1 ? 'acierto' : 'aciertos'}
      </p>
      <div className="table-choices">
        {running && (
          <>
            <button type="button" className="table-btn is-main" onClick={() => setHits(hits + 1)}>
              +1
            </button>
            <button type="button" className="table-btn" onClick={() => setHits(hits - 1)}>
              −1
            </button>
          </>
        )}
        {left > 0 && (
          <button
            type="button"
            className={`table-btn${started ? '' : ' is-main'}`}
            onClick={() => setRunning(!running)}
          >
            {running ? 'Pausa' : started ? 'Seguir' : 'Empezar'}
          </button>
        )}
        {!running && started && (
          <>
            {left === 0 && (
              <>
                <button type="button" className="table-btn" onClick={() => setHits(hits + 1)}>
                  +1
                </button>
                <button type="button" className="table-btn" onClick={() => setHits(hits - 1)}>
                  −1
                </button>
              </>
            )}
            <button type="button" className="table-btn is-main" onClick={() => onDone(hits)}>
              Listo
            </button>
          </>
        )}
      </div>
    </TableDialog>
  );
}
