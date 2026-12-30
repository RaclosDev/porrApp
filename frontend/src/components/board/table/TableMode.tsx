import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import { useWakeLock } from '../../../hooks/useWakeLock';
import type { SheetActions } from '../sheet/sheetTypes';
import BidsTable from './BidsTable';
import ClockTable from './ClockTable';
import LifeTable from './LifeTable';
import RoundsTable from './RoundsTable';
import TableDialog from './TableDialog';
import TallyTable from './TallyTable';
import type { TableTool } from './tableTools';
import { forgetTable } from './useTableState';
import './tableMode.css';

export interface TableProps {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions: SheetActions;
  onClose: () => void;
  onFinish: () => void;
}

/** La partida a pantalla completa, con el móvil en medio de la mesa: se apunta mientras se juega. */
export default function TableMode({
  tool,
  ...props
}: Omit<TableProps, 'onFinish'> & { tool: TableTool }) {
  const { match, label, onClose } = props;
  // Con un apunte de camino no se hace otro: dos toques seguidos no lo repiten.
  const actions = { ...props.actions, busy: props.actions.busy || !!props.actions.adding };
  const ref = useRef<HTMLDivElement>(null);
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  useDialogFocus(ref, { onEscape: onClose });
  useWakeLock(true);

  useEffect(() => {
    // Salir de la pantalla completa del navegador (el gesto de atrás) cierra también la mesa.
    const onFullscreen = () => {
      if (!document.fullscreenElement) closing.current();
    };
    const { style } = document.documentElement;
    const before = style.overflow;
    style.overflow = 'hidden';
    document.addEventListener('fullscreenchange', onFullscreen);
    // En el iPhone no la hay: la mesa ocupa la ventana igual.
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    return () => {
      style.overflow = before;
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const onFinish = () => {
    forgetTable(match.id);
    // Los puntos de liga a mano se reparten en la hoja.
    if (match.rules.leagueSystem === 'MANUAL') onClose();
    else void actions.finish();
  };
  const settle = (winner: number) => {
    forgetTable(match.id);
    void actions.settle(winner);
  };
  const places = [...match.state.sides].sort((a, b) => a.placement - b.placement);
  const winners = match.sides.filter((side) => match.state.leaderSideIds.includes(side.id));
  return createPortal(
    <div
      ref={ref}
      className="table-mode"
      role="dialog"
      aria-modal="true"
      aria-label={match.gameName}
      tabIndex={-1}
    >
      {tool.kind === 'LIFE' && (
        <LifeTable {...props} actions={actions} onFinish={onFinish} tool={tool} />
      )}
      {tool.kind === 'TALLY' && (
        <TallyTable {...props} actions={actions} onFinish={onFinish} tool={tool} />
      )}
      {tool.kind === 'BIDS' && (
        <BidsTable {...props} actions={actions} onFinish={onFinish} tool={tool} />
      )}
      {tool.kind === 'CLOCK' && <ClockTable {...props} actions={actions} onFinish={onFinish} />}
      {tool.kind === 'ROUNDS' && (
        <RoundsTable {...props} actions={actions} onFinish={onFinish} tool={tool} />
      )}
      {match.state.finished && (
        <TableDialog
          title={
            winners.length === 1
              ? `Gana ${label(winners[0])}`
              : `Empate: ${winners.map(label).join(' y ')}`
          }
        >
          {tool.kind !== 'LIFE' && (
            <ol className="table-places">
              {places.map((side) => (
                <li key={side.sideId}>
                  <span>{label(match.sides.find((one) => one.id === side.sideId)!)}</span>
                  <strong>{side.total}</strong>
                </li>
              ))}
            </ol>
          )}
          {winners.length > 1 && match.rules.leagueSystem !== 'MANUAL' && (
            <div className="table-choices">
              {winners.map((side) => (
                <button
                  key={side.id}
                  type="button"
                  className="table-btn"
                  disabled={actions.busy}
                  onClick={() => settle(side.id)}
                >
                  Desempata {label(side)}
                </button>
              ))}
            </div>
          )}
          <div className="table-choices">
            <button
              type="button"
              className="table-btn is-main"
              disabled={actions.busy}
              onClick={onFinish}
            >
              Terminar partida
            </button>
            <button
              type="button"
              className="table-btn"
              disabled={actions.busy || match.entries.length === 0}
              onClick={() => void actions.remove(match.entries[match.entries.length - 1].id)}
            >
              Deshacer lo último
            </button>
          </div>
        </TableDialog>
      )}
    </div>,
    document.body,
  );
}
