import { Check } from 'lucide-react';
import { useCopiedFlag } from '../../../hooks/useCopiedFlag';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { isSingleShot, isSolo } from '../boardFormat';
import type { SheetPartProps } from './sheetTypes';

/** Lo que se puede hacer con la partida entera: terminarla, repetirla, compartirla, reabrirla o borrarla. */
export default function SheetButtons({ match, actions }: Omit<SheetPartProps, 'label'>) {
  const playing = match.status === 'PLAYING';
  const manual = match.rules.leagueSystem === 'MANUAL' && !isSolo(match);
  const single = isSingleShot(match.sheet, match.rules);
  // Los bandos secretos se saben al acabar: con el resultado ya puesto (reabierta), aún se cambian.
  // En un torneo, los emparejamientos los pone el torneo.
  const canRegroup =
    !match.tournamentRound &&
    (match.entries.length === 0 || (match.rules.teams === 'FACTIONS' && single));
  const canReopen = !playing && match.canReopen;
  const canDelete = match.canDelete && !match.tournamentRound;
  // «Enlace para mirar» dice «Copiado» 2 s tras copiar.
  const [copied, copiedFlag] = useCopiedFlag<'watch'>();
  // Una de un solo resultado, reabierta sin querer, se vuelve a cerrar tal como estaba.
  return (
    <div className="tracker-actions board-sheet-actions">
      {playing &&
        match.canEdit &&
        match.entries.length > 0 &&
        (!match.state.finished || single) &&
        !manual && (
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
        )}
      {!playing && (
        <>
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
        </>
      )}
      {playing && match.watchToken && (
        <button
          type="button"
          className="glass-btn"
          onClick={async () => {
            if ((await actions.watchLink()) === true) copiedFlag('watch');
          }}
        >
          {copied === 'watch' ? (
            <span className="icon-swap">
              <Check size={16} strokeWidth={2.25} aria-hidden="true" /> Copiado
            </span>
          ) : (
            'Enlace para mirar'
          )}
        </button>
      )}
      {playing && actions.regroup && canRegroup && match.sides.length > 1 && (
        <button type="button" className="glass-btn" onClick={actions.regroup}>
          {match.rules.teams === 'FACTIONS' ? 'Cambiar bandos' : 'Cambiar equipos'}
        </button>
      )}
      {(canReopen || canDelete) && (
        <details className="board-more">
          <summary>{canReopen ? 'Reabrir o borrar' : 'Más opciones'}</summary>
          <div>
            {canReopen && (
              <button
                type="button"
                className="glass-btn"
                disabled={actions.busy}
                onClick={(event) => {
                  ignoreDoubleTap(event);
                  actions.reopen();
                }}
              >
                Reabrir
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="glass-btn danger-btn"
                disabled={actions.busy}
                onClick={actions.deleteMatch}
              >
                {playing ? 'Quitar partida' : 'Borrar partida'}
              </button>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
