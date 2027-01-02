import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PokerLeague from '../../pages/PokerLeague';
import {
  levelsError,
  newFormat,
  structureText,
} from '../../components/poker/settings/settingsDraft';
import { queryKeys } from '../../services/queryKeys';
import { request } from '../../services/http';
import type { PokerLeagueData, PokerSession, PokerSettings } from '../../services/endpoints/poker';
import { setValue } from '../selectMenu';
import { confirmAction } from '../../utils/confirmAction';

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
    remove: vi.fn(),
  }),
}));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));

const level = (small: number, big: number, minutes = 15) => ({ small, big, ante: 0, minutes });
const settings: PokerSettings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: { costCents: 500, chips: 5000, limit: 1, throughLevel: 1 },
  addOn: null,
  prizeShares: [100],
  levels: [level(25, 50), level(50, 100)],
};
const ana = { playerId: 1, name: 'Ana', rebuys: 1, addOns: 0 };
const luis = { playerId: 2, name: 'Luis', rebuys: 0, addOns: 0 };
const live: PokerSession = {
  id: 13,
  revision: 7,
  date: '2026-11-14',
  settings,
  startedAt: 1,
  closedAt: null,
  entries: [ana, luis, { ...luis, playerId: 3, name: 'Paz' }],
  eliminations: [],
  clock: { level: 0, endsAt: null, remainingMs: 60_000 },
  potCents: 3500,
  prizes: [3500],
  results: [],
};
const closed: PokerSession = {
  ...live,
  closedAt: 5_000,
  results: [{ ...ana, place: 1, paidCents: 1500, prizeCents: 3500 }],
};
const leagueWith = (
  open: PokerSession[],
  over: Partial<PokerLeagueData> = {},
): PokerLeagueData => ({
  id: 8,
  name: 'Sábados',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  myPlayerId: 1,
  players: live.entries.map(({ playerId: id, name }) => ({ id, name, guest: id !== 1 })),
  current: open[0] ?? null,
  upcoming: open,
  serverNow: 10_000,
  ...over,
});

let league: PokerLeagueData;
let history: PokerSession[];
let client: QueryClient;
const sent: { path: string; json: unknown }[] = [];

// Los torneos son de noviembre de 2026: con otro año, las fechas lo llevarían escrito.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 20) });
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  sent.length = 0;
  history = [];
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  vi.mocked(request).mockImplementation(async (path, options) => {
    const init = options as { method?: string; json?: unknown } | undefined;
    if (init?.method) sent.push({ path, json: init.json });
    return path.endsWith('/history') ? history : league;
  });
});

function show(
  path = '/poker/mesa',
  view: 'home' | 'table' | 'statistics' | 'hallOfFame' | 'history' = 'table',
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <PokerLeague leagueId="8" view={view} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });

it('cada marca lleva cómo se veía a ese jugador, para que no choque con las de otros', async () => {
  league = leagueWith([live]);
  show();
  const buy = await button('Recompra de Luis');
  // Quien ya ha gastado sus recompras tiene la bala apagada y no se puede tocar.
  const spent = await button('Recompra de Ana');
  expect(spent).toBeDisabled();
  expect(spent).toHaveClass('is-spent');
  expect(buy).not.toHaveClass('is-spent');
  await act(async () => void fireEvent.click(buy));
  expect(sent[0].json).toMatchObject({
    action: 'REBUY',
    revision: 7,
    playerId: 2,
    seen: { rebuys: 0, addOns: 0, out: false },
  });
});

it('al cerrarse el torneo que se mira, la mesa dice quién ganó y lleva al resultado', async () => {
  league = leagueWith([live], { owner: false });
  show();
  await screen.findByRole('timer');
  league = leagueWith([], { owner: false });
  history = [closed];
  await act(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
  });
  expect(await screen.findByText('Ganó Ana')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver resultado' })).toHaveAttribute(
    'href',
    '/poker/historico',
  );
  expect(screen.queryByText('La mesa está libre')).toBeNull();

  // Lo reabren: vuelve a estar en juego y ya no lo ha ganado nadie.
  league = leagueWith([live], { owner: false });
  await act(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
  });
  expect(await screen.findByRole('timer')).toBeInTheDocument();
  expect(screen.queryByText('Ganó Ana')).toBeNull();
});

it('si queda otro torneo abierto, quien miraba el cerrado ve quién ganó encima de él', async () => {
  const next = { ...live, id: 14, startedAt: null, clock: null };
  league = leagueWith([live, next]);
  show();
  await screen.findByRole('timer');
  league = leagueWith([next]);
  history = [closed];
  await act(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
  });
  expect(await screen.findByRole('heading', { name: 'Ganó Ana' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /Inscripciones abiertas/ })).toBeInTheDocument();
});

it('apuntarse desde el enlace a un torneo en curso da un solo aviso', async () => {
  const without = { ...live, entries: live.entries.slice(1) };
  league = leagueWith([without]);
  show('/?torneo=13&invitacion=1', 'home');
  const dialog = await screen.findByRole('dialog', { name: 'Te invitan a un torneo' });
  league = leagueWith([live]);
  await act(
    async () =>
      void fireEvent.click(
        within(dialog).getByRole('button', { name: 'Unirme al torneo en curso' }),
      ),
  );
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Te has apuntado al torneo'),
  );
  expect(screen.queryByRole('dialog', { name: 'Te invitan a un torneo' })).toBeNull();
});

it('una casilla vacía de «Preparar torneo» sigue vacía al recargar', async () => {
  league = leagueWith([]);
  const first = show('/poker/mesa?nuevo=1');
  setValue(await screen.findByLabelText('Entrada (€)'), '');
  first.unmount();
  const second = show('/poker/mesa?nuevo=1');
  const buyIn = await screen.findByLabelText('Entrada (€)');
  expect(buyIn).toHaveValue('');
  expect(buyIn).toBeInvalid();
  setValue(buyIn, '5');
  fireEvent.click(await button('Siguiente'));
  const unlimited = () => screen.findByLabelText('Recompras sin límite');
  if (!(screen.getByLabelText('Activar recompras') as HTMLInputElement).checked) {
    fireEvent.click(screen.getByLabelText('Activar recompras'));
  }
  if (((await unlimited()) as HTMLInputElement).checked) fireEvent.click(await unlimited());
  setValue(screen.getByLabelText('Recompras por jugador'), '');
  setValue(screen.getAllByLabelText('Importe (€)')[0], '');
  expect(screen.getByText(/^– € → /)).toBeInTheDocument();
  second.unmount();
  show('/poker/mesa?nuevo=1');
  expect(await unlimited()).not.toBeChecked();
  expect(screen.getByLabelText('Recompras por jugador')).toBeInvalid();
});

it.each([
  ['el lápiz', () => screen.getByRole('button', { name: 'Editar el torneo' })],
  ['la pestaña de otro torneo', () => screen.getAllByRole('tab')[1]],
])('con el reparto a medio cambiar, %s pregunta antes de perderlo', async (_, target) => {
  league = leagueWith([live, { ...live, id: live.id + 1 }]);
  show();
  fireEvent.click(await button('Cambiar reparto'));
  const first = () => screen.queryByLabelText('Puesto 1 (%)');
  setValue(first()!, '61');
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  await act(async () => void fireEvent.click(target()));
  expect(confirmAction).toHaveBeenCalledOnce();
  expect(first()).toHaveValue(61);
  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  await act(async () => void fireEvent.click(target()));
  await waitFor(() => expect(first()).toBeNull());
});

it('sin cambios en el reparto, el lápiz abre la edición sin preguntar', async () => {
  league = leagueWith([live]);
  show();
  fireEvent.click(await button('Cambiar reparto'));
  fireEvent.click(await button('Editar el torneo'));
  expect(await screen.findByRole('heading', { name: 'Editar torneo en juego' })).toBeVisible();
  expect(confirmAction).not.toHaveBeenCalled();
});

it('un borrador con la fecha ya pasada se abre por el paso de la fecha, puesta en hoy', async () => {
  league = leagueWith([]);
  const first = show('/poker/mesa?nuevo=1');
  setValue(await screen.findByLabelText('Entrada (€)'), '7');
  fireEvent.click(await button('Siguiente'));
  first.unmount();
  const [key, text] = Object.entries(sessionStorage).find(([name]) => /preparar/.test(name))!;
  const saved = JSON.parse(text as string);
  sessionStorage.setItem(
    key,
    JSON.stringify({ ...saved, schedule: { ...saved.schedule, day: '2020-01-01' } }),
  );

  show('/poker/mesa?nuevo=1');
  expect(await screen.findByLabelText('Entrada (€)')).toHaveValue('7');
  expect(await button('Hoy')).toHaveAttribute('aria-pressed', 'true');
});

it('recargar a mitad de «Preparar torneo» conserva lo escrito y el paso, y «Volver» lo borra', async () => {
  league = leagueWith([]);
  const first = show('/poker/mesa?nuevo=1');
  setValue(await screen.findByLabelText('Entrada (€)'), '7');
  fireEvent.click(await button('Siguiente'));
  first.unmount();

  const second = show('/poker/mesa?nuevo=1');
  expect(await screen.findByText('Niveles de ciegas')).toBeInTheDocument();
  fireEvent.click(await button('Atrás'));
  expect(await screen.findByLabelText('Entrada (€)')).toHaveValue('7');
  fireEvent.click(await button('Volver'));
  second.unmount();
  expect(sessionStorage).toHaveLength(0);

  // Otra cuenta en la misma pestaña no ve el borrador.
  const third = show('/poker/mesa?nuevo=1');
  setValue(await screen.findByLabelText('Entrada (€)'), '9');
  third.unmount();
  league = leagueWith([], { myPlayerId: 2 });
  show('/poker/mesa?nuevo=1');
  expect(await screen.findByLabelText('Entrada (€)')).toHaveValue('0');
});

it('un torneo nuevo no parte de las cantidades fijas del anterior', () => {
  expect(newFormat({ ...settings, prizeAmounts: [1500] })).toEqual({
    ...settings,
    prizeAmounts: null,
  });
});

it('los niveles se cuentan sin los descansos y el error dice cuál falla', () => {
  const rest = level(0, 0, 10);
  const levels = [level(25, 50), level(50, 100), rest, level(100, 200)];
  expect(structureText({ ...settings, levels })).toBe('3 niveles · 0 h 55 min · con recompras');
  expect(levelsError(levels)).toBeNull();
  expect(levelsError([...levels.slice(0, 3), level(200, 100)])).toBe(
    'Nivel 3: la ciega grande debe superar a la pequeña.',
  );
  expect(levelsError([...levels, rest])).toBe('El torneo no puede acabar con un descanso.');
});

it('«Deshacer» lleva cómo quedó el jugador tras la marca, no cómo está al pulsarlo', async () => {
  const table = { ...live, settings: { ...settings, rebuy: { ...settings.rebuy!, limit: null } } };
  const withLuis = (rebuys: number, over: Partial<PokerSession> = {}) =>
    leagueWith([{ ...table, entries: [ana, { ...luis, rebuys }], ...over }]);
  league = withLuis(0);
  show();
  const buy = await button('Recompra de Luis');
  league = withLuis(1);
  await act(async () => void fireEvent.click(buy));
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  // Otra persona quita esa recompra y apunta dos buenas antes de que se pulse «Deshacer».
  league = withLuis(2, { revision: 10 });
  await act(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.poker('8'), exact: true });
  });
  const message = vi.mocked(toast.success).mock.calls[0][0] as (shown: {
    id: string;
  }) => React.ReactElement;
  render(message({ id: 'aviso' }));
  await act(async () => void fireEvent.click(await button('Deshacer')));
  expect(sent.at(-1)?.json).toMatchObject({
    action: 'UNDO_REBUY',
    playerId: 2,
    seen: { rebuys: 1, addOns: 0, out: false },
  });
});

it('al abrir la pantalla completa se quita el aviso de deshacer, que taparía «Cerrar»', async () => {
  vi.mocked(toast.success).mockReturnValue('UNDO_REBUY-2');
  league = leagueWith([live]);
  show();
  const rebuy = await button('Recompra de Luis');
  await act(async () => void fireEvent.click(rebuy));
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(toast.dismiss).not.toHaveBeenCalledWith('UNDO_REBUY-2');
  fireEvent.click(await button('Pantalla completa'));
  expect(toast.dismiss).toHaveBeenCalledWith('UNDO_REBUY-2');
});

it('al abrir el cierre se quita el aviso de deshacer, que taparía «Cerrar y guardar»', async () => {
  vi.mocked(toast.success).mockReturnValue('UNDO_ELIMINATION-2');
  league = leagueWith([{ ...live, eliminations: [3] }]);
  show();
  const out = await button('Eliminar a Luis');
  league = leagueWith([{ ...live, revision: 8, eliminations: [3, 2] }]);
  await act(async () => void fireEvent.click(out));
  const close = await button(/^Cerrar torneo/);
  expect(toast.success).toHaveBeenCalled();
  expect(toast.dismiss).not.toHaveBeenCalledWith('UNDO_ELIMINATION-2');
  fireEvent.click(close);
  expect(await button('Cerrar y guardar')).toBeInTheDocument();
  expect(toast.dismiss).toHaveBeenCalledWith('UNDO_ELIMINATION-2');
});

it('tras cambiar de apodo, Datos, el podio y la ficha dicen el nombre de ahora', async () => {
  league = leagueWith([], { players: [{ id: 1, name: 'Anita', guest: false }] });
  history = [closed];
  const home = show('/', 'home');
  expect(await screen.findByRole('list', { name: /Podio de la liga/ })).toHaveTextContent('Anita');
  expect(screen.getByText('Anita', { selector: '.poker-champion strong' })).toBeInTheDocument();
  home.unmount();
  const data = show('/poker/estadisticas', 'statistics');
  expect(await screen.findByRole('table')).toHaveTextContent('Anita');
  data.unmount();
  // El histórico enseña el torneo como se jugó; la ficha que abre, el jugador de hoy.
  show('/poker/historico', 'history');
  fireEvent.click((await screen.findAllByRole('button', { name: 'Ver el perfil de Ana' }))[0]);
  expect(await screen.findByRole('dialog', { name: 'Perfil de Anita' })).toBeInTheDocument();
});

it('quien acaba de entrar dice qué invitado era, o que es nuevo, y no se le vuelve a preguntar', async () => {
  const bea = { ...luis, playerId: 4, name: 'Bea' };
  history = [{ ...closed, entries: [ana, bea] }];
  league = leagueWith([], { canSayWho: true, owner: false, admin: false });
  league.players.push({ id: 4, name: 'Bea', guest: true });
  show('/', 'home');
  expect(await screen.findByRole('heading', { name: '¿Quién eres?' })).toBeInTheDocument();
  // Solo se ofrecen los que no tienen cuenta y con quienes no ha jugado.
  expect(screen.queryByRole('button', { name: 'Soy Ana' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Soy Bea' })).toBeNull();
  await act(async () => void fireEvent.click(await button('Soy nuevo')));
  expect(sent.at(-1)).toEqual({ path: '/poker/8/me', json: { playerId: 1 } });
  // Con el nombre de otro no basta un toque: antes dice qué torneos se lleva.
  history = [{ ...closed, entries: [luis], results: [{ ...closed.results[0], ...luis }] }];
  await act(async () => void (await client.invalidateQueries()));
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  await act(async () => void fireEvent.click(await button('Soy Luis')));
  expect(vi.mocked(confirmAction).mock.lastCall?.[0]).toMatchObject({
    title: '¿Eres Luis?',
    message: 'Te quedas con sus torneos (1): el último, 14 nov.',
  });
  expect(sent).toHaveLength(1);
  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  league = { ...league, myPlayerId: 2, canSayWho: false };
  await act(async () => void fireEvent.click(await button('Soy Luis')));
  expect(sent.at(-1)).toEqual({ path: '/poker/8/me', json: { playerId: 2 } });
  await waitFor(() => expect(screen.queryByText('¿Quién eres?')).toBeNull());
});
