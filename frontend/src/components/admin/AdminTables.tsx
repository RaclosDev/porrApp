import { queryKeys } from '../../services/queryKeys';
import { ArrowUp, Bell, BellOff, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AndroidLogo, AppleLogo } from '../icons/PhoneLogos';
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

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

const madridDay = new Intl.DateTimeFormat('es-ES', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Europe/Madrid',
});
const madridTime = new Intl.DateTimeFormat('es-ES', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Madrid',
});

/** La hora exacta en corto: «hoy, 14:07», «ayer, 22:04» o «12/12, 22:04». */
function exactWhen(time: number, now: number) {
  const day = madridDay.format(new Date(time));
  if (day === madridDay.format(new Date(now))) return `hoy, ${madridTime.format(new Date(time))}`;
  if (day === madridDay.format(new Date(now - DAY_MS)))
    return `ayer, ${madridTime.format(new Date(time))}`;
  return dateTime.format(new Date(time));
}

/**
 * «hace 5 min», «hace 3 h», «ayer»…, con un punto si está conectada ahora, y debajo la hora exacta: en el
 * móvil no hay «pasar por encima», así que se ve siempre.
 */
function LastSeen({ at, now }: { at: string; now: number }) {
  const time = Date.parse(at);
  const ago = Math.max(0, now - time);
  const minutes = Math.round(ago / 60_000);
  const recent = minutes < 30 * 24 * 60;
  const text =
    ago < ONLINE_MS
      ? 'Ahora'
      : minutes < 60
        ? relative.format(-minutes, 'minute')
        : minutes < 24 * 60
          ? relative.format(-Math.round(minutes / 60), 'hour')
          : recent
            ? relative.format(-Math.round(minutes / (24 * 60)), 'day')
            : dateTime.format(new Date(time));
  return (
    <time className="admin-last-seen" dateTime={new Date(time).toISOString()}>
      <span className="admin-last-seen__ago">
        {ago < ONLINE_MS && <span className="admin-online-dot" aria-hidden="true" />}
        {text}
      </span>
      {recent && ago >= ONLINE_MS && (
        <span className="admin-last-seen__exact">{exactWhen(time, now)}</span>
      )}
    </time>
  );
}

/** Filtros rápidos de «Cuentas», contados desde la hora de los datos del panel. */
type AccountFilter = 'all' | 'today' | 'week' | 'new' | 'noLeagues' | 'noNotices';
const DAY_MS = 86_400_000;
const ACCOUNT_FILTERS: {
  key: AccountFilter;
  label: string;
  test: (u: AdminUser, now: number) => boolean;
}[] = [
  { key: 'all', label: 'Todas', test: () => true },
  {
    key: 'today',
    label: 'Activas hoy',
    test: (u, now) => now - Date.parse(u.lastActiveAt) < DAY_MS,
  },
  {
    key: 'week',
    label: 'Esta semana',
    test: (u, now) => now - Date.parse(u.lastActiveAt) < 7 * DAY_MS,
  },
  {
    key: 'new',
    label: 'Nuevas (7 días)',
    test: (u, now) => now - Date.parse(u.joinedAt) < 7 * DAY_MS,
  },
  { key: 'noLeagues', label: 'Sin ligas', test: (u) => u.leagues === 0 },
  { key: 'noNotices', label: 'Sin avisos', test: (u) => !u.notifications },
];

/** Conectada en los últimos 5 minutos: se marca con un punto. */
const ONLINE_MS = 5 * 60_000;

function NoticesBell({ on }: { on: boolean }) {
  const label = on ? 'Avisos activados' : 'Sin avisos';
  const Icon = on ? Bell : BellOff;
  return (
    <span className={`admin-bell${on ? ' is-on' : ''}`} role="img" aria-label={label} title={label}>
      <Icon size={on ? 15 : 12} aria-hidden="true" />
    </span>
  );
}

/** Los móviles desde los que ha entrado: iPhone, Android, los dos o ninguno. */
function Phones({ iphone, android }: { iphone: boolean; android: boolean }) {
  return (
    <>
      {iphone && (
        <span className="admin-phone" role="img" aria-label="iPhone" title="iPhone">
          <AppleLogo size={15} />
        </span>
      )}
      {android && (
        <span className="admin-phone is-android" role="img" aria-label="Android" title="Android">
          <AndroidLogo size={16} />
        </span>
      )}
    </>
  );
}

/** Pestaña «Cuentas»: las últimas cuentas conectadas, ordenables por cualquier columna. */
export function AdminAccounts({
  users,
  now,
}: {
  users: AdminOverview['recentUsers'];
  /** Hora de los datos del panel: de ella salen «hace 5 min» y los filtros. */
  now: number;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [sort, setSort] = useState<{ key: AccountSort; desc: boolean }>({
    key: 'lastActiveAt',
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
    const test = ACCOUNT_FILTERS.find((f) => f.key === filter)?.test ?? (() => true);
    const found = users.filter(
      (u) => test(u, now) && (!query || normalize(`${u.name} ${u.email}`).includes(query)),
    );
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
  }, [users, search, sort, filter, now]);

  // Al ordenar o buscar, las filas se deslizan a su sitio en vez de saltar.
  const accountsBody = useFlip<HTMLTableSectionElement>(visible.map((u) => u.id).join(','));

  return (
    <section className="league-admin-card" aria-labelledby="admin-accounts-title">
      <div className="league-admin-card-head">
        <h2 className="admin-section-title" id="admin-accounts-title">
          Últimas conexiones
        </h2>
        <ListCount shown={visible.length} total={users.length} noun="cuentas" />
      </div>
      <div className="league-admin-toolbar">
        <SearchBox value={search} onChange={setSearch} label="Buscar por nombre o email" />
        <div className="league-admin-filter" role="group" aria-label="Filtrar cuentas">
          {ACCOUNT_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              className={filter === f.key ? 'is-active' : ''}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
              <span className="admin-filter-count">
                {users.filter((u) => f.test(u, now)).length}
              </span>
            </button>
          ))}
        </div>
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
            Últimas cuentas conectadas; pulsa una cabecera para ordenar por esa columna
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
                <td className="is-head is-strong">
                  {u.name}
                  <NoticesBell on={u.notifications} />
                  <Phones iphone={u.iphone} android={u.android} />
                </td>
                <td className="is-wide is-muted" data-label="Email">
                  <a className="admin-mail" href={`mailto:${u.email}`}>
                    {u.email}
                  </a>
                </td>
                <td data-label="Acceso">
                  <span className="admin-pill">{METHOD_LABELS[u.method] ?? u.method}</span>
                </td>
                <td data-label="Alta">{dateTime.format(new Date(u.joinedAt))}</td>
                <td data-label="Última vez">
                  <LastSeen at={u.lastActiveAt} now={now} />
                </td>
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.adminOverview() });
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

type LeagueSort = 'createdAt' | 'members' | 'name';
const LEAGUE_SORTS: { key: LeagueSort; label: string }[] = [
  { key: 'createdAt', label: 'Más recientes' },
  { key: 'members', label: 'Más miembros' },
  { key: 'name', label: 'Nombre' },
];

export function AdminLeagues({ leagues }: { leagues: AdminOverview['leagues'] }) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<string>('ALL');
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [sort, setSort] = useState<LeagueSort>('createdAt');
  const kinds = useMemo(() => {
    const present = new Set(leagues.map((l) => l.kind));
    return [
      ...Object.keys(KIND_LABELS).filter((k) => present.has(k)),
      ...[...present].filter((k) => !(k in KIND_LABELS)),
    ];
  }, [leagues]);
  const visible = useMemo(() => {
    const query = normalize(search.trim());
    const found = leagues.filter(
      (l) =>
        (kind === 'ALL' || l.kind === kind) &&
        (!onlyPublic || l.isPublic) &&
        (!query || normalize(`${l.name} ${l.owner ?? ''}`).includes(query)),
    );
    if (sort === 'members') return [...found].sort((a, b) => b.members - a.members);
    if (sort === 'name') return [...found].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return found;
  }, [leagues, search, kind, onlyPublic, sort]);

  const leaguesBody = useFlip<HTMLTableSectionElement>(visible.map((l) => l.id).join(','));

  return (
    <section className="league-admin-card" aria-labelledby="admin-leagues-list-title">
      <div className="league-admin-card-head">
        <h2 className="admin-section-title" id="admin-leagues-list-title">
          Ligas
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
        <button
          type="button"
          className={`admin-toggle${onlyPublic ? ' is-active' : ''}`}
          aria-pressed={onlyPublic}
          onClick={() => setOnlyPublic((value) => !value)}
        >
          Solo públicas
        </button>
        {/* Ligas no tiene cabeceras ordenables: el orden se elige aquí también en el escritorio. */}
        <div className="admin-sort-select is-always">
          <label htmlFor="admin-leagues-sort">Ordenar por</label>
          <select
            id="admin-leagues-sort"
            className="glass-input"
            value={sort}
            onChange={(event) => setSort(event.target.value as LeagueSort)}
          >
            {LEAGUE_SORTS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <caption className="sr-only">
            Ligas creadas hace menos tiempo, con su clase y miembros
          </caption>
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
