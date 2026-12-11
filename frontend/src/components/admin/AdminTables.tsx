import { ArrowUp, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useFlip } from '../../hooks/useFlip';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { AdminOverview } from '../../types/api';
import { setAdminLeaguePlan } from '../../services/endpoints/admin';
import { errorMessage } from '../../utils/errors';
import { KIND_LABELS, METHOD_LABELS, dateTime, kindLabel, normalize } from './adminFormat';

function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <div className="league-admin-search">
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        className="glass-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={`${label}…`}
        aria-label={label}
      />
    </div>
  );
}

function ListCount({ shown, total, noun }: { shown: number; total: number; noun: string }) {
  return (
    <p className="admin-list-count" aria-live="polite">
      {shown === total ? `${total} ${noun}` : `${shown} de ${total} ${noun}`}
    </p>
  );
}

type AdminUser = AdminOverview['recentUsers'][number];
type AccountSort = 'name' | 'email' | 'method' | 'joinedAt' | 'lastActiveAt' | 'leagues';

/** Columnas de «Cuentas»; las fechas y los recuentos empiezan por lo más reciente o lo mayor. */
const ACCOUNT_COLUMNS: {
  key: AccountSort;
  label: string;
  numeric?: boolean;
  descFirst?: boolean;
  value: (user: AdminUser) => string | number;
}[] = [
  { key: 'name', label: 'Nombre', value: (u) => normalize(u.name) },
  { key: 'email', label: 'Email', value: (u) => normalize(u.email) },
  { key: 'method', label: 'Acceso', value: (u) => METHOD_LABELS[u.method] ?? u.method },
  { key: 'joinedAt', label: 'Alta', descFirst: true, value: (u) => Date.parse(u.joinedAt) },
  {
    key: 'lastActiveAt',
    label: 'Última vez',
    descFirst: true,
    value: (u) => Date.parse(u.lastActiveAt),
  },
  { key: 'leagues', label: 'Ligas', numeric: true, descFirst: true, value: (u) => u.leagues },
];

/** Pestaña «Cuentas»: las últimas cuentas creadas, ordenables por cualquier columna. */
export function AdminAccounts({ users }: { users: AdminOverview['recentUsers'] }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: AccountSort; desc: boolean }>({
    key: 'joinedAt',
    desc: true,
  });
  const sortBy = (key: AccountSort) =>
    setSort((current) =>
      current.key === key
        ? { key, desc: !current.desc }
        : { key, desc: Boolean(ACCOUNT_COLUMNS.find((c) => c.key === key)?.descFirst) },
    );
  const visible = useMemo(() => {
    const query = normalize(search.trim());
    const found = query
      ? users.filter((u) => normalize(`${u.name} ${u.email}`).includes(query))
      : users;
    const column = ACCOUNT_COLUMNS.find((c) => c.key === sort.key);
    if (!column) return found;
    const direction = sort.desc ? -1 : 1;
    return [...found].sort((a, b) => {
      const x = column.value(a);
      const y = column.value(b);
      const order =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'es');
      return order * direction;
    });
  }, [users, search, sort]);

  // Al ordenar o buscar, las filas se deslizan a su sitio en vez de saltar.
  const accountsBody = useFlip<HTMLTableSectionElement>(visible.map((u) => u.id).join(','));

  return (
    <section className="league-admin-card" aria-labelledby="admin-accounts-title">
      <div className="league-admin-card-head">
        <h2 className="admin-section-title" id="admin-accounts-title">
          Últimas cuentas
        </h2>
        <ListCount shown={visible.length} total={users.length} noun="cuentas" />
      </div>
      <div className="league-admin-toolbar">
        <SearchBox value={search} onChange={setSearch} label="Buscar por nombre o email" />
        {/* En el móvil no hay cabeceras que pulsar: el orden se elige aquí. */}
        <div className="admin-sort-select">
          <label htmlFor="admin-accounts-sort">Ordenar por</label>
          <select
            id="admin-accounts-sort"
            className="glass-input"
            value={sort.key}
            onChange={(event) => sortBy(event.target.value as AccountSort)}
          >
            {ACCOUNT_COLUMNS.map((column) => (
              <option key={column.key} value={column.key}>
                {column.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="admin-sort-direction"
            onClick={() => sortBy(sort.key)}
            aria-label={sort.desc ? 'Orden descendente: cambiar' : 'Orden ascendente: cambiar'}
          >
            <ArrowUp size={15} className={`sort-arrow${sort.desc ? ' is-desc' : ''}`} />
          </button>
        </div>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <caption className="sr-only">
            Últimas cuentas creadas; pulsa una cabecera para ordenar por esa columna
          </caption>
          <thead>
            <tr>
              {ACCOUNT_COLUMNS.map((column) => {
                const active = sort.key === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={column.numeric ? 'is-num' : undefined}
                    aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                  >
                    <button
                      type="button"
                      className={`admin-sort-btn${active ? ' is-active' : ''}`}
                      onClick={() => sortBy(column.key)}
                    >
                      {column.label}
                      <ArrowUp
                        size={12}
                        aria-hidden="true"
                        className={`sort-arrow${active && sort.desc ? ' is-desc' : ''}`}
                      />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={accountsBody}>
            {visible.map((u) => (
              <tr key={u.id} data-flip-key={u.id}>
                <td className="is-head is-strong">{u.name}</td>
                <td className="is-wide is-muted" data-label="Email">
                  {u.email}
                </td>
                <td data-label="Acceso">
                  <span className="admin-pill">{METHOD_LABELS[u.method] ?? u.method}</span>
                </td>
                <td data-label="Alta">{dateTime.format(new Date(u.joinedAt))}</td>
                <td data-label="Última vez">{dateTime.format(new Date(u.lastActiveAt))}</td>
                <td className="is-num" data-label="Ligas">
                  {u.leagues}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="admin-table-empty">Ninguna cuenta coincide.</p>}
      </div>
    </section>
  );
}

/** Pestaña «Ligas»: ligas más recientes, con filtro por clase. */
type AdminLeague = AdminOverview['leagues'][number];

const PLAN_OPTIONS: { value: AdminLeague['plan']; label: string }[] = [
  { value: 'FREE', label: 'Gratis' },
  { value: 'LIGA', label: 'Liga' },
  { value: 'CLUB', label: 'Club' },
  { value: 'CUSTOM', label: 'A medida' },
];

/** Plan y música de una liga de póker; se cambian a mano mientras no haya pagos en la app. */
function AdminLeaguePlan({ league }: { league: AdminLeague }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (league.kind !== 'POKER') return <span className="is-muted">—</span>;
  async function save(plan: AdminLeague['plan'], pokerMusic: boolean) {
    setBusy(true);
    try {
      await setAdminLeaguePlan(league.id, plan, pokerMusic);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      toast.success('Plan guardado');
    } catch (error) {
      toast.error(errorMessage(error, 'No se pudo cambiar el plan'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="admin-plan">
      <select
        aria-label={`Plan de ${league.name}`}
        value={league.plan}
        disabled={busy}
        onChange={(event) =>
          void save(event.target.value as AdminLeague['plan'], league.pokerMusic)
        }
      >
        {PLAN_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <label>
        <input
          type="checkbox"
          checked={league.pokerMusic}
          disabled={busy}
          onChange={(event) => void save(league.plan, event.target.checked)}
        />
        Música
      </label>
    </span>
  );
}

export function AdminLeagues({ leagues }: { leagues: AdminOverview['leagues'] }) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<string>('ALL');
  const kinds = useMemo(() => {
    const present = new Set(leagues.map((l) => l.kind));
    return [
      ...Object.keys(KIND_LABELS).filter((k) => present.has(k)),
      ...[...present].filter((k) => !(k in KIND_LABELS)),
    ];
  }, [leagues]);
  const visible = useMemo(() => {
    const query = normalize(search.trim());
    return leagues.filter(
      (l) =>
        (kind === 'ALL' || l.kind === kind) &&
        (!query || normalize(`${l.name} ${l.owner ?? ''}`).includes(query)),
    );
  }, [leagues, search, kind]);

  const leaguesBody = useFlip<HTMLTableSectionElement>(visible.map((l) => l.id).join(','));

  return (
    <section className="league-admin-card" aria-labelledby="admin-leagues-list-title">
      <div className="league-admin-card-head">
        <h2 className="admin-section-title" id="admin-leagues-list-title">
          Ligas más recientes
        </h2>
        <ListCount shown={visible.length} total={leagues.length} noun="ligas" />
      </div>
      <div className="league-admin-toolbar">
        <SearchBox value={search} onChange={setSearch} label="Buscar liga o creador" />
        {kinds.length > 1 && (
          <div
            className="league-admin-filter admin-kind-filter"
            role="group"
            aria-label="Filtrar por clase"
          >
            {['ALL', ...kinds].map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                className={kind === k ? 'is-active' : ''}
                onClick={() => setKind(k)}
              >
                {k === 'ALL' ? 'Todas' : kindLabel(k)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <caption className="sr-only">Ligas, de la más reciente a la más antigua</caption>
          <thead>
            <tr>
              <th scope="col">Nombre</th>
              <th scope="col">Clase</th>
              <th scope="col">Pública</th>
              <th scope="col">Creada por</th>
              <th scope="col" className="is-num">
                Miembros
              </th>
              <th scope="col">Creada</th>
              <th scope="col">Plan</th>
            </tr>
          </thead>
          <tbody ref={leaguesBody}>
            {visible.map((l) => (
              <tr key={l.id} data-flip-key={l.id}>
                <td className="is-head is-strong">{l.name}</td>
                <td data-label="Clase">
                  <span className="admin-pill">{kindLabel(l.kind)}</span>
                </td>
                <td data-label="Pública">
                  {l.isPublic ? <span className="admin-pill is-accent">Sí</span> : 'No'}
                </td>
                <td className="is-muted" data-label="Creada por">
                  {l.owner ?? '—'}
                </td>
                <td className="is-num" data-label="Miembros">
                  {l.members}
                </td>
                <td data-label="Creada">{dateTime.format(new Date(l.createdAt))}</td>
                <td data-label="Plan">
                  <AdminLeaguePlan league={l} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="admin-table-empty">Ninguna liga coincide.</p>}
      </div>
    </section>
  );
}
