import {
  ChevronLeft,
  ChevronRight,
  Coins,
  HandCoins,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { PokerResultsEdit, PokerSession } from '../../services/endpoints/poker';
import { confirmAction } from '../../utils/confirmAction';
import SheetDialog from '../SheetDialog';
import { useCloseWhen } from '../../hooks/useCloseWhen';
import { useKeptChoice } from '../../hooks/useKeptChoice';
import { useFlip } from '../../hooks/useFlip';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import { Purchases } from './PokerBadges';
import EmptyState from '../EmptyState';
import { PlaceBadge } from '../PlaceBadge';
import { RosterAvatar, RosterName } from '../RosterFaces';
import RosterPodium from '../RosterPodium';
import PokerResultEditor from './PokerResultEditor';
import { FullPrizesTip } from './PokerCloseDialog';
import {
  chips,
  euros,
  lastClosedSession,
  percent,
  pokerStandings,
  type PokerNames,
  settlements,
  shortDate,
  signedEuros,
  pointsText,
  standingLabel,
  tournamentDate,
} from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';
import SelectMenu from '../SelectMenu';
import Tabs from '../Tabs';

/** Verde si gana, rojo si pierde. */
const netClass = (cents: number) =>
  cents > 0 ? 'poker-net is-up' : cents < 0 ? 'poker-net is-down' : 'poker-net';

function Net({ cents, paidCents }: { cents: number; paidCents?: number }) {
  return (
    <td className={netClass(cents)}>
      {signedEuros(cents)}
      {/* En el móvil no cabe la columna de lo aportado: baja bajo el neto. */}
      {paidCents != null && <small className="poker-row-extra">aportó {euros(paidCents)}</small>}
    </td>
  );
}

interface HistoryProps {
  leagueId?: string;
  sessions: PokerSession[];
  /** Con `admin`, botones para corregir o borrar el torneo que se ve. */
  admin?: boolean;
  busy?: boolean;
  /** Si otra persona lo cambió mientras tanto, no guarda y devuelve cómo ha quedado. */
  onEdit?: (session: PokerSession, changes: PokerResultsEdit) => Promise<boolean | PokerSession>;
  onDelete?: (session: PokerSession) => Promise<boolean>;
  /** Torneo que se puede reabrir (el último cerrado, en sus primeras 24 h) y cómo hacerlo. */
  reopenId?: number | null;
  onReopen?: (session: PokerSession) => Promise<boolean>;
}

export function PokerHistory({
  leagueId = '',
  sessions,
  admin = false,
  busy = false,
  onEdit,
  onDelete,
  reopenId = null,
  onReopen,
}: HistoryProps) {
  const [selected, select] = useKeptChoice('pokerTournament', leagueId);
  const selectedId = selected === null ? null : Number(selected);
  const setSelectedId = (id: number | null) => select(id === null ? null : String(id));
  const [sheet, setSheet] = useState<'payments' | 'edit' | null>(null);
  // Orden cronológico, como las jornadas: «anterior» lleva al torneo más antiguo.
  const ordered = [...sessions].reverse();
  const found = ordered.findIndex((session) => session.id === selectedId);
  const latest = lastClosedSession(sessions);
  const index = found === -1 && latest ? ordered.indexOf(latest) : found;
  const session = ordered[index];
  // Una hoja abierta es del torneo con el que se abrió: si desaparece, no pasa a otro.
  const gone = sheet !== null && found === -1;
  useCloseWhen(gone, 'Ese torneo ya no está en el histórico', () => setSheet(null));
  function open(next: 'payments' | 'edit') {
    setSelectedId(session.id);
    setSheet(next);
  }
  // ‹ ›: el torneo entra por el lado hacia el que se avanza.
  const slide = useSlideDirection(index);
  // Solo los torneos finalizados por fichas tienen esa columna; en móvil va bajo el nombre.
  const hasChips = session?.results.some((result) => result.finalChips != null) ?? false;
  const payments = session ? settlements(session.results) : [];

  async function remove(target: PokerSession) {
    const confirmed = await confirmAction({
      title: 'Borrar torneo',
      message: `Se quitará el torneo del ${tournamentDate(target.date)} del histórico y de las estadísticas. No se puede deshacer.`,
      confirmLabel: 'Borrar torneo',
    });
    if (confirmed && (await onDelete?.(target))) setSelectedId(null);
  }

  async function reopen(target: PokerSession) {
    const confirmed = await confirmAction({
      title: 'Reabrir torneo',
      message:
        'Vuelve a la mesa con el reloj parado. Lo repartido se descarta y se vuelve a calcular al cerrar.',
      confirmLabel: 'Reabrir torneo',
    });
    if (confirmed) await onReopen?.(target);
  }

  return (
    <section className="paper-panel album-sheet poker-panel">
      <h2>Histórico de torneos</h2>
      {!session ? (
        <EmptyState
          icon="history"
          title="Aún no hay torneos cerrados"
          action={{ to: pokerRoutes.table.to, label: 'Ir a la mesa' }}
        >
          Al cerrar cada torneo quedan aquí la clasificación, los premios y las recompras.
        </EmptyState>
      ) : (
        <>
          <div className="md-round-bar poker-round-bar">
            <button
              type="button"
              className="glass-btn md-round-step"
              onClick={() => setSelectedId(ordered[index - 1].id)}
              disabled={index === 0}
              aria-label="Torneo anterior"
            >
              <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
            </button>
            <SelectMenu
              className="md-round-select"
              label="Seleccionar torneo"
              value={String(session.id)}
              onChange={(next) => setSelectedId(Number(next))}
              items={ordered.map((item, position) => ({
                value: String(item.id),
                label: `Torneo ${position + 1} · ${shortDate(item.date)}`,
              }))}
            />
            <button
              type="button"
              className="glass-btn md-round-step"
              onClick={() => setSelectedId(ordered[index + 1].id)}
              disabled={index === ordered.length - 1}
              aria-label="Torneo siguiente"
            >
              <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <dl key={`facts-${session.id}`} className={`poker-history-facts ${slide}`}>
            <div>
              <dt>Jugadores</dt>
              <dd>{session.results.length}</dd>
            </div>
            <div>
              <dt>Bote</dt>
              <dd>{euros(session.potCents)}</dd>
            </div>
            <div>
              <dt>Entrada</dt>
              <dd>{euros(session.settings.buyInCents)}</dd>
            </div>
            <div>
              <dt>Fichas</dt>
              <dd>{chips(session.settings.startingChips)}</dd>
            </div>
          </dl>
          {(session.leftoverCents ?? 0) !== 0 && (
            <p className="poker-history-leftover">
              {(session.leftoverCents ?? 0) > 0 ? 'Sobran' : 'Repartido de más:'}{' '}
              <strong>{euros(Math.abs(session.leftoverCents ?? 0))}</strong>
              {(session.leftoverCents ?? 0) > 0 && ' sin repartir'}
              <FullPrizesTip rows={session.results} leftoverCents={session.leftoverCents ?? 0} />
            </p>
          )}
          {(payments.length > 0 || admin) && (
            <div className="poker-actions poker-history-actions">
              {payments.length > 0 && (
                <button
                  type="button"
                  className="glass-btn poker-history-payments-btn"
                  aria-haspopup="dialog"
                  aria-label={`Quién paga a quién · ${payments.length} ${payments.length === 1 ? 'pago' : 'pagos'}`}
                  onClick={() => open('payments')}
                >
                  <HandCoins size={20} aria-hidden="true" />
                  <span>Quién paga a quién</span>
                  <span className="poker-history-payments-count">{payments.length}</span>
                </button>
              )}
              {admin && onEdit && (
                <button
                  type="button"
                  className="glass-btn poker-history-icon-btn"
                  aria-haspopup="dialog"
                  aria-label="Editar"
                  title="Editar el torneo"
                  disabled={busy}
                  onClick={() => open('edit')}
                >
                  <Pencil size={18} aria-hidden="true" />
                </button>
              )}
              {admin && onDelete && (
                <button
                  type="button"
                  className="glass-btn poker-out-btn poker-history-icon-btn"
                  aria-label="Borrar"
                  title="Borrar el torneo"
                  disabled={busy}
                  onClick={() => void remove(session)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {onReopen && session.id === reopenId && (
            <button
              type="button"
              className="glass-btn poker-history-reopen"
              disabled={busy}
              onClick={() => void reopen(session)}
            >
              <RotateCcw size={18} aria-hidden="true" />
              <span>Reabrir torneo</span>
            </button>
          )}
          {sheet === 'payments' && !gone && (
            <SheetDialog
              title="Quién paga a quién"
              subtitle={tournamentDate(session.date)}
              onClose={() => setSheet(null)}
            >
              <div className="sheet-dialog-body">
                <ul className="poker-payments" aria-label="Pagos para saldar el torneo">
                  {payments.map((payment) => (
                    <li
                      key={`${payment.fromId}-${payment.toId}`}
                      className={
                        payment.toId === null || payment.fromId === null ? 'is-leftover' : undefined
                      }
                    >
                      {payment.fromId === null ? (
                        <span className="poker-payment-pot" aria-hidden="true">
                          <Coins size={18} />
                        </span>
                      ) : (
                        <RosterAvatar playerId={payment.fromId} name={payment.from} size={32} />
                      )}
                      {payment.fromId === null ? (
                        <span>
                          Sin cubrir por el bote: falta por pagar a <strong>{payment.to}</strong>
                        </span>
                      ) : payment.toId === null ? (
                        <span>
                          <strong>{payment.from}</strong> paga al <strong>sobrante</strong>
                        </span>
                      ) : (
                        <span>
                          <strong>{payment.from}</strong> paga a <strong>{payment.to}</strong>
                        </span>
                      )}
                      <strong className="poker-payment-amount">{euros(payment.cents)}</strong>
                      {payment.toId === null ? (
                        <span className="poker-payment-pot" aria-hidden="true">
                          <Coins size={18} />
                        </span>
                      ) : (
                        <RosterAvatar playerId={payment.toId} name={payment.to} size={32} />
                      )}
                    </li>
                  ))}
                </ul>
                {(session.leftoverCents ?? 0) > 0 && (
                  <p className="poker-payments-leftover">
                    Sobran <strong>{euros(session.leftoverCents ?? 0)}</strong> sin repartir
                    <FullPrizesTip
                      rows={session.results}
                      leftoverCents={session.leftoverCents ?? 0}
                    />
                  </p>
                )}
              </div>
            </SheetDialog>
          )}
          {sheet === 'edit' && !gone && onEdit && (
            <PokerResultEditor
              key={session.id}
              session={session}
              busy={busy}
              onSave={(changes, opened) => onEdit(opened, changes)}
              onClose={() => setSheet(null)}
            />
          )}
          <RosterPodium
            label="Podio del torneo"
            places={session.results.slice(0, 3).map((result) => ({
              playerId: result.playerId,
              place: result.place,
              name: result.name,
              rebuys: result.rebuys,
              addOns: result.addOns,
              value: result.prizeCents > 0 ? euros(result.prizeCents) : 'Sin premio',
            }))}
          />
          <div
            key={`results-${session.id}`}
            className={`poker-table-scroll ${slide}`}
            role="region"
            aria-label={`Resultados del ${tournamentDate(session.date)}`}
            tabIndex={0}
          >
            <table className="poker-table poker-results-table">
              <thead>
                <tr>
                  <th scope="col">Puesto</th>
                  <th scope="col">Jugador</th>
                  {hasChips && (
                    <th scope="col" className="poker-col-chips">
                      Fichas finales
                    </th>
                  )}
                  <th scope="col" className="poker-col-paid">
                    Aportado
                  </th>
                  <th scope="col">Premio</th>
                  <th scope="col" className="poker-col-points">
                    Puntos
                  </th>
                  <th scope="col">Neto</th>
                </tr>
              </thead>
              <tbody>
                {session.results.map((result) => (
                  <tr key={result.playerId}>
                    <td>
                      <PlaceBadge place={result.place} />
                    </td>
                    <th scope="row">
                      <span className="poker-player">
                        <RosterAvatar
                          playerId={result.playerId}
                          name={result.name}
                          size={28}
                          zoomable
                        />
                        <span>
                          <RosterName playerId={result.playerId} name={result.name} />
                          {result.finalChips != null && (
                            <small className="poker-row-extra">
                              {chips(result.finalChips)} fichas
                            </small>
                          )}
                          {(result.rebuys > 0 || result.addOns > 0) && (
                            <Purchases rebuys={result.rebuys} addOns={result.addOns} inline />
                          )}
                        </span>
                      </span>
                    </th>
                    {hasChips && (
                      <td className="poker-col-chips">
                        {result.finalChips == null ? '—' : chips(result.finalChips)}
                      </td>
                    )}
                    <td className="poker-col-paid">{euros(result.paidCents)}</td>
                    <td className={result.prizeCents > 0 ? 'poker-strong' : undefined}>
                      {euros(result.prizeCents)}
                      <small className="poker-points-extra">
                        {pointsText(result.points ?? 0)} {result.points === 1 ? 'pt' : 'pts'}
                      </small>
                    </td>
                    <td className="poker-col-points">{pointsText(result.points ?? 0)}</td>
                    <Net
                      cents={result.prizeCents - result.paidCents}
                      paidCents={result.paidCents}
                    />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

type Standing = ReturnType<typeof pokerStandings>[number];
interface StatisticColumn {
  label: string;
  value: (row: Standing) => number | string;
  /** Si sube cuanto más bajo es (el puesto medio): el primer clic ordena de menor a mayor. */
  lowFirst?: boolean;
  cell: (row: Standing) => ReactNode;
}

const playerColumn: Omit<StatisticColumn, 'cell'> = {
  label: 'Jugador',
  value: (row) => row.name,
  lowFirst: true,
};

/** Una pestaña por tema, con las columnas que caben en el móvil sin desplazar la tabla. */
const statisticTabs: {
  id: string;
  label: string;
  columns: StatisticColumn[];
  /** Lo que no se entiende por el rótulo, en una línea bajo la tabla. */
  note?: string;
}[] = [
  {
    id: 'general',
    label: 'General',
    columns: [
      {
        label: 'Puntos',
        value: (row) => row.points,
        cell: (row) => <b className="poker-strong">{pointsText(row.points)}</b>,
      },
      { label: 'Torneos', value: (row) => row.played, cell: (row) => row.played },
      { label: 'Victorias', value: (row) => row.wins, cell: (row) => row.wins },
    ],
  },
  {
    id: 'places',
    label: 'Podios',
    note: 'Aplausos: el primer puesto sin premio',
    columns: [
      { label: 'Podios', value: (row) => row.podiums, cell: (row) => row.podiums },
      { label: 'Aplausos', value: (row) => row.applause, cell: (row) => row.applause },
      {
        label: 'Puesto medio',
        value: (row) => row.places / row.played,
        lowFirst: true,
        cell: (row) => formatPlace.format(row.places / row.played),
      },
    ],
  },
  {
    id: 'money',
    label: 'Dinero',
    note: 'Neto: premios menos lo aportado · ROI: neto entre lo aportado',
    columns: [
      {
        label: 'Premios',
        value: (row) => row.prizes,
        cell: (row) => euros(row.prizes),
      },
      {
        label: 'Neto',
        value: (row) => row.prizes - row.paid,
        cell: (row) => (
          <span className={netClass(row.prizes - row.paid)}>
            {signedEuros(row.prizes - row.paid)}
          </span>
        ),
      },
      {
        label: 'ROI',
        value: (row) => roi(row) ?? -Infinity,
        cell: (row) => (roi(row) === null ? '—' : percent(roi(row)!)),
      },
    ],
  },
  {
    id: 'streaks',
    label: 'Rachas',
    note: 'Racha: podios seguidos',
    columns: [
      { label: 'Racha', value: (row) => row.streak, cell: (row) => row.streak },
      { label: 'Mejor racha', value: (row) => row.bestStreak, cell: (row) => row.bestStreak },
      {
        label: '% victorias',
        value: (row) => row.wins / row.played,
        cell: (row) => percent(row.wins / row.played),
      },
    ],
  },
  {
    id: 'buys',
    label: 'Compras',
    columns: [
      { label: 'Recompras', value: (row) => row.rebuys, cell: (row) => row.rebuys },
      { label: 'Add-ons', value: (row) => row.addOns, cell: (row) => row.addOns },
      {
        label: '% con premio',
        value: (row) => row.cashes / row.played,
        cell: (row) => percent(row.cashes / row.played),
      },
    ],
  },
];

const formatPlace = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

/** Flechas de ordenar: las dos tenues sin orden; la del sentido elegido, marcada. */
function SortIcon() {
  return (
    <svg className="poker-sort-icon" viewBox="0 0 12 16" width="10" height="14" aria-hidden="true">
      <path className="poker-sort-up" d="M2 6.5 6 2.5l4 4" />
      <path className="poker-sort-down" d="M2 9.5l4 4 4-4" />
    </svg>
  );
}

/** Rentabilidad: neto entre lo aportado; no existe si el jugador nunca puso dinero. */
const roi = (row: Standing) => (row.paid > 0 ? (row.prizes - row.paid) / row.paid : null);

export function PokerStatistics({
  leagueId = '',
  sessions,
  players,
}: {
  leagueId?: string;
  sessions: PokerSession[];
  players?: PokerNames;
}) {
  const standings = pokerStandings(sessions, players);
  const rankOf = new Map(standings.map((row) => [row.playerId, row.rank]));
  const [sort, setSort] = useState<{ column: number; ascending: boolean } | null>(null);
  const [tabId, setTabId] = useKeptChoice('pokerStats', leagueId);
  const tab = statisticTabs.find((item) => item.id === tabId) ?? statisticTabs[0];
  const columns = [playerColumn, ...tab.columns];
  const sorted = [...standings];
  if (sort) {
    const { value } = columns[sort.column];
    sorted.sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const comparison =
        typeof left === 'string' && typeof right === 'string'
          ? left.localeCompare(right, 'es', { sensitivity: 'base' })
          : Number(left) - Number(right);
      return (
        (sort.ascending ? comparison : -comparison) ||
        // Los empates siguen la clasificación, para que el número de puesto cuadre con el orden.
        (rankOf.get(a.playerId) ?? 0) - (rankOf.get(b.playerId) ?? 0) ||
        a.name.localeCompare(b.name, 'es') ||
        a.playerId - b.playerId
      );
    });
  }
  // Al ordenar una columna las filas se deslizan a su nuevo sitio.
  const bodyRef = useFlip<HTMLTableSectionElement>(
    `${tabId}-${sort?.column}-${sort?.ascending}-${sorted.map((row) => row.playerId).join(',')}`,
  );
  return (
    <section className="paper-panel album-sheet poker-panel">
      <h2>Estadísticas de la liga</h2>
      {standings.length === 0 ? (
        <EmptyState
          icon="stats"
          title="Sin estadísticas todavía"
          action={{ to: pokerRoutes.table.to, label: 'Ir a la mesa' }}
        >
          Con el primer torneo cerrado verás victorias, podios, aplausos y el neto de cada jugador.
        </EmptyState>
      ) : (
        <>
          <p className="poker-note">
            {sessions.length} {sessions.length === 1 ? 'torneo cerrado' : 'torneos cerrados'} ·{' '}
            {standings.length} jugadores
          </p>
          <RosterPodium
            label="Podio de la liga por puntos"
            places={standings.slice(0, 3).map((row) => ({
              playerId: row.playerId,
              place: row.rank,
              name: row.name,
              value: standingLabel(row),
            }))}
          />
          <Tabs
            className="poker-stats-tabs"
            aria-label="Estadísticas por tema"
            fill
            items={statisticTabs}
            value={tab.id}
            onChange={(id) => {
              setTabId(id);
              setSort(null);
            }}
          />
          <div
            className="poker-table-scroll"
            role="region"
            aria-label="Clasificación de la liga de póker"
          >
            <table className="poker-table poker-stats-table">
              <thead>
                <tr>
                  {columns.map((column, index) => (
                    <th
                      key={column.label}
                      scope="col"
                      aria-sort={
                        sort?.column === index
                          ? sort.ascending
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        className="poker-sort"
                        onClick={() =>
                          setSort((previous) => ({
                            column: index,
                            ascending:
                              previous?.column === index
                                ? !previous.ascending
                                : Boolean(column.lowFirst),
                          }))
                        }
                      >
                        <span>{column.label}</span>
                        <SortIcon />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {sorted.map((row) => (
                  <tr key={row.playerId} data-flip-key={row.playerId}>
                    <th scope="row">
                      <span className="poker-player">
                        <PlaceBadge place={rankOf.get(row.playerId) ?? 0} />
                        <RosterAvatar playerId={row.playerId} name={row.name} size={28} zoomable />
                        <RosterName
                          playerId={row.playerId}
                          name={row.name}
                          className="poker-stats-name"
                        />
                      </span>
                    </th>
                    {tab.columns.map((column) => (
                      <td key={column.label}>{column.cell(row)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tab.note && <p className="poker-note">{tab.note}</p>}
        </>
      )}
    </section>
  );
}
