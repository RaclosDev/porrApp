import MarkPaidButton from './MarkPaidButton';
import { memo, type CSSProperties } from 'react';
import { PlayerAvatar, PlayerName } from '../PlayerCard';
import { ArrowDown, ChevronRight } from 'lucide-react';
import { UserAvatar } from '../Avatar';
import { pointsUnit } from '../../utils/points';
import AnimatedNumber from '../AnimatedNumber';
import { useFlip } from '../../hooks/useFlip';
import type { LeaderboardRow, SortColumn } from '../../hooks/useLeaderboard';
import { isOwnRow, type LeaderboardColumn } from './leaderboardColumns';

interface LeaderboardTableProps {
  rows: LeaderboardRow[];
  columns: LeaderboardColumn[];
  isMatchday: boolean;
  userId: string | number | null | undefined;
  userName: string | null | undefined;
  sortColumn: SortColumn;
  sortDirection: 'asc' | 'desc';
  onSort: (column: SortColumn) => void;
  /** Abre lo que se ve de un participante: su porra o la pantalla de jornadas. */
  /** Abre las predicciones de una fila; sin él, las filas no se abren (la Fórmula 1). */
  onOpenRow?: (row: LeaderboardRow) => void;
  /** Texto del botón del cromo que hace lo mismo que pulsar la fila. */
  openRowLabel?: string;
  /** Solo para quien administra: la liga en la que puede marcar como pagada la cuota de una fila. */
  markPaidIn?: number | string;
}

const TOTAL_CELL_STYLE: CSSProperties = {
  color: 'var(--accent-text)',
  fontWeight: 'bold',
  fontSize: '1.1em',
  textAlign: 'center',
};

/** Bajo el puesto: cuántos ha subido o bajado con la última jornada. */
function RankMove({ places }: { places: number }) {
  const up = places > 0;
  const count = Math.abs(places);
  return (
    <span className={`lb-move${up ? ' is-up' : ''}`}>
      <span aria-hidden="true">
        {up ? '▲' : '▼'}
        {count}
      </span>
      <span className="sr-only">
        {`${up ? 'Sube' : 'Baja'} ${count} ${count === 1 ? 'puesto' : 'puestos'}`}
      </span>
    </span>
  );
}

/** Filas que se ven de un vistazo: por debajo, la tuya sale también encima de la tabla. */
const NEAR_ROWS = 10;

/** Baja a tu fila y deja ahí el foco. */
function goToOwnRow() {
  const row = document.querySelector<HTMLElement>('#leaderboard-body-tab tr.is-me');
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  row?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  row?.querySelector<HTMLElement>('.player-link')?.focus({ preventScroll: true });
}

/** Tu puesto y tus puntos en la columna ordenada; al tocarlo, tu fila. */
function OwnRowJump({ row, column }: { row: LeaderboardRow; column: SortColumn }) {
  const points = Number(row.points[column]) || 0;
  return (
    <button
      type="button"
      className="lb-own-jump"
      onClick={goToOwnRow}
      aria-label={`Ir a tu fila: ${row.rank}.º, ${points} ${pointsUnit(points)}`}
    >
      <span className="lb-rank">{row.rank}</span>
      <UserAvatar url={row.avatarUrl} userId={row.userId} name={row.name} size={28} />
      <span className="min-w-0 flex-1 truncate">{row.name}</span>
      <span className="tabular-nums">
        {points} {pointsUnit(points)}
      </span>
      <ArrowDown size={16} aria-hidden="true" />
    </button>
  );
}

/** Tabla de la clasificación, ordenable por columna. Con las mismas filas no se repinta. */
export default memo(function LeaderboardTable({
  rows,
  columns,
  isMatchday,
  userId,
  userName,
  sortColumn,
  sortDirection,
  onSort,
  onOpenRow,
  openRowLabel = 'Ver su predicción',
  markPaidIn,
}: LeaderboardTableProps) {
  // Al ordenar una columna o cambiar de vista (General/Jornada), las filas se deslizan a su puesto.
  const bodyRef = useFlip<HTMLTableSectionElement>(
    `${sortColumn}|${sortDirection}|${isMatchday}|${rows.map((r) => r.key).join(',')}`,
  );
  // La flecha de la columna ordenada gira al cambiar de sentido en vez de cambiar de golpe.
  const sortIndicator = (key: SortColumn) =>
    sortColumn !== key ? null : (
      <span className={`sort-arrow${sortDirection === 'desc' ? ' is-desc' : ''}`}> ▲</span>
    );

  const headerStyle: CSSProperties = {
    userSelect: 'none',
    whiteSpace: 'nowrap',
    transition: 'color 0.2s, background 0.2s',
    background: 'transparent',
    color: 'inherit',
  };

  const columnClass = (col: LeaderboardColumn) => {
    if (col.kind === 'total') return '';
    // Por jornadas, toda columna de puntos es estrecha: el resto del ancho es para el nombre.
    return isMatchday ? 'lb-matchday-cell' : 'leaderboard-mobile-detail';
  };

  const own = rows.findIndex((row) => isOwnRow(row, userId, userName));

  return (
    <div className="ranking-table-scroll">
      {own >= NEAR_ROWS && rows[own].paid && <OwnRowJump row={rows[own]} column={sortColumn} />}
      <table
        className={`leaderboard-table${isMatchday && columns.length > 2 ? ' is-tight' : ''}`}
        style={{ '--phases': columns.length - 1 } as CSSProperties}
      >
        <thead>
          <tr>
            <th>Pos</th>
            <th>Participante</th>
            {columns.map((col) => (
              <th
                key={col.key}
                className={columnClass(col)}
                style={headerStyle}
                aria-sort={
                  sortColumn === col.key
                    ? sortDirection === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
              >
                <button
                  type="button"
                  className="leaderboard-sort-button"
                  onClick={() => onSort(col.key)}
                  title={`Ordenar por ${col.label}`}
                  aria-label={`Ordenar por ${col.label}`}
                >
                  <span data-phase={col.phaseLabel}>{col.shortLabel || col.label}</span>
                  <span aria-hidden="true">{sortIndicator(col.key)}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody id="leaderboard-body-tab" ref={bodyRef}>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + 2}>
                <p role="status" className="py-6 text-muted">
                  Todavía no hay participantes en la clasificación.
                </p>
              </td>
            </tr>
          )}
          {rows.map((r) => {
            const open = r.id != null && onOpenRow ? () => onOpenRow(r) : undefined;
            const action = open ? { label: openRowLabel, run: open } : undefined;
            const isPending = !r.paid;
            const isMe = isOwnRow(r, userId, userName);
            const rowStyle: CSSProperties = {
              background: !isMe && isPending ? 'rgba(255, 165, 0, 0.05)' : 'transparent',
            };

            return (
              <tr
                key={r.key}
                data-flip-key={r.key}
                className={
                  [isMe && 'is-me', open && 'can-open'].filter(Boolean).join(' ') || undefined
                }
                style={open ? { ...rowStyle, cursor: 'pointer' } : rowStyle}
                onClick={open}
              >
                <td className="text-center">
                  <span className="lb-rank">{r.rank ?? '-'}</span>
                  {r.moved !== undefined && <RankMove places={r.moved} />}
                </td>
                <td>
                  <div className="flex justify-start items-center flex-nowrap gap-1.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <PlayerAvatar
                        url={r.avatarUrl}
                        userId={r.userId}
                        name={r.name}
                        size={28}
                        predictionId={r.id}
                        action={action}
                      />
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        <span className="text-[1.1em]">
                          <strong>
                            <PlayerName
                              name={r.name}
                              userId={r.userId}
                              avatarUrl={r.avatarUrl}
                              predictionId={r.id}
                              action={action}
                            />
                            {isMe && (
                              <span className="text-accent-text ml-[5px] text-[0.75rem] whitespace-nowrap">
                                (Tú)
                              </span>
                            )}
                          </strong>
                        </span>
                        {isPending &&
                          (markPaidIn != null && r.userId != null ? (
                            <MarkPaidButton groupId={markPaidIn} userId={r.userId} name={r.name} />
                          ) : (
                            <span
                              className="lb-unpaid-badge"
                              title="Pago pendiente. El administrador debe marcarlo como pagado para mostrar sus puntos."
                            >
                              Sin pagar
                            </span>
                          ))}
                        {r.points.eliminated && (
                          <span
                            className="lb-unpaid-badge lb-out-badge"
                            title="Superviviente: eliminado. Sus jornadas superadas ya no suben."
                          >
                            Eliminado
                          </span>
                        )}
                      </div>
                    </div>

                    {open && (
                      <button
                        className="lb-open-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          open();
                        }}
                        title={isMatchday ? `Ver lo que predijo ${r.name}` : 'Ver porra'}
                      >
                        <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
                        <span className="sr-only">
                          {isMatchday
                            ? `Ver lo que predijo ${r.name}`
                            : `Ver la porra de ${r.name}`}
                        </span>
                      </button>
                    )}
                  </div>
                </td>
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={columnClass(col)}
                    style={col.kind === 'total' ? TOTAL_CELL_STYLE : undefined}
                  >
                    {col.kind === 'total' ? (
                      <span className="lb-total-value">
                        {r.paid ? (
                          <AnimatedNumber
                            value={r.points.total ?? 0}
                            format={(n) => `${Math.round(n)} ${pointsUnit(Math.round(n))}`}
                          />
                        ) : (
                          '-'
                        )}
                      </span>
                    ) : r.paid ? (
                      `${r.points[col.key] ?? 0}`
                    ) : (
                      '-'
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
