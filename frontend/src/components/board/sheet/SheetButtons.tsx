import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { isSingleShot, isSolo } from '../boardFormat';
import type { SheetPartProps } from './sheetTypes';

/** Lo siguiente con la partida: terminarla o, acabada, la revancha. Lo demás está en «···». */
export default function SheetButtons({ match, actions }: Omit<SheetPartProps, 'label'>) {
  if (match.status === 'PLAYING') {
    const manual = match.rules.leagueSystem === 'MANUAL' && !isSolo(match);
    const single = isSingleShot(match.sheet, match.rules);
    // Una de un solo resultado, reabierta sin querer, se vuelve a cerrar tal como estaba.
    const canFinish =
      match.canEdit && match.entries.length > 0 && (!match.state.finished || single) && !manual;
    if (!canFinish) return null;
    return (
      <div className="tracker-actions board-sheet-actions">
        <button
          type="button"
          className="glass-btn"
          disabled={actions.busy}
          onClick={(event) => {
            ignoreDoubleTap(event);
            actions.finish();
          }}
        >
          Terminar partida
        </button>
      </div>
    );
  }
  return (
    <div className="tracker-actions board-sheet-actions is-done">
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={actions.busy}
        onClick={(event) => {
          // El segundo toque caería en quien gana la partida nueva.
          ignoreDoubleTap(event);
          actions.rematch();
        }}
      >
        Revancha
      </button>
      <button type="button" className="glass-btn" onClick={actions.newGame}>
        Otro juego
      </button>
      <button
        type="button"
        className="glass-btn"
        onClick={(event) => {
          // Sin menú del sistema, el segundo toque descargaría otra vez la imagen.
          ignoreDoubleTap(event);
          actions.share();
        }}
      >
        Compartir
      </button>
    </div>
  );
}
