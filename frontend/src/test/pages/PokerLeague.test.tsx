import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PokerHome from '../../components/poker/PokerHome';
import PokerTournamentInviteDialog from '../../components/poker/PokerTournamentInviteDialog';
import PokerLive from '../../components/poker/PokerLive';
import PokerLateEntry from '../../components/poker/PokerLateEntry';
import { PokerHistory, PokerStatistics } from '../../components/poker/PokerHistory';
import PokerSettingsForm from '../../components/poker/PokerSettingsForm';
import { PokerProfiles } from '../../components/poker/PokerPlayerCard';
import PokerLeague from '../../pages/PokerLeague';
import type { PokerLeagueData, PokerSession, PokerSettings } from '../../services/endpoints/poker';
import { ApiError } from '../../services/apiError';
import { request } from '../../services/http';
import { confirmAction } from '../../utils/confirmAction';
import { euros } from '../../components/poker/pokerFormat';
import { historySettled } from '../historySettled';
import { getSelectMenu, optionLabels, chooseOption, setValue } from '../selectMenu';

/** Importe como lo deja toHaveTextContent, que normaliza el espacio no separable. */
const money = (cents: number) => euros(cents).replace(/\s/g, ' ');

vi.mock('../../services/http', () => ({ request: vi.fn() }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
const api = vi.mocked(request);
const onAttend = vi.fn();
const date = '2026-11-14';
const settings: PokerSettings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: null,
  addOn: null,
  prizeShares: [70, 30],
  levels: [
    { small: 25, big: 50, ante: 0, minutes: 15 },
    { small: 50, big: 100, ante: 0, minutes: 15 },
  ],
};
const entries = [
  { playerId: 1, name: 'Ana', rebuys: 0, addOns: 0 },
  { playerId: 2, name: 'Luis', rebuys: 1, addOns: 1 },
  { playerId: 3, name: 'Paz', rebuys: 0, addOns: 0 },
];
const session: PokerSession = {
  id: 13,
  revision: 2,
  date,
  settings,
  startedAt: null,
  closedAt: null,
  entries,
  eliminations: [],
  clock: null,
  potCents: 3000,
  prizes: [2100, 900],
  results: [],
};
const league: PokerLeagueData = {
  id: 8,
  name: 'Sábados',
  joinCode: 'P0KER8',
  owner: true,
  admin: true,
  myPlayerId: 1,
  players: entries.map(({ playerId: id, name }) => ({ id, name, guest: id !== 1 })),
  current: session,
  serverNow: 1_000,
};

beforeEach(async () => {
  sessionStorage.clear();
  await historySettled();
  // Lo elegido en la prueba anterior (torneo, pestaña) se guarda en esta entrada.
  window.history.replaceState(null, '');
  // Sin vi.fn: resetAllMocks lo vaciaría con la pantalla aún montada, y un repintado suelto fallaría.
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

/** Pestaña de las estadísticas del póker. */
const statsTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

function set(label: string, value: string, scope: Pick<typeof screen, 'getByLabelText'> = screen) {
  setValue(scope.getByLabelText(label, { exact: true }), value);
}

function renderLeague(view: 'table' | 'history' = 'table') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PokerLeague leagueId="8" view={view} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('valida el reparto y guarda la estructura, los límites y los importes en céntimos', async () => {
  // Las fechas anteriores a hoy no se pueden elegir.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 10));
  const save = vi.fn().mockResolvedValue(true);
  const cancel = vi.fn();
  render(
    <PokerSettingsForm
      date={date}
      settings={settings}
      editing={false}
      busy={false}
      onCancel={cancel}
      onSave={save}
    />,
  );
  expect(screen.getByRole('button', { name: 'Torneo' })).toHaveAttribute('aria-current', 'step');
  fireEvent.click(screen.getByRole('button', { name: /^Fecha: / }));
  expect(screen.getByRole('button', { name: 'lunes, 9 de noviembre' })).toBeDisabled();
  click('sábado, 21 de noviembre');
  expect(screen.getByRole('button', { name: /^Fecha: / })).toHaveAccessibleName(
    'Fecha: sábado, 21 de noviembre',
  );
  set('Entrada (€)', '12.45');
  set('Fichas iniciales', '8000');
  click('Siguiente');

  click('Añadir descanso');
  click('Siguiente');
  expect(screen.getByRole('alert')).toHaveTextContent('no puede acabar con un descanso');
  click('Añadir nivel');
  const level = within(screen.getByRole('group', { name: 'Ciegas · nivel 3' }));
  set('Pequeña', '75', level);
  set('Grande', '150', level);
  fireEvent.click(screen.getByLabelText('Activar ante'));
  set('Ante', '10', level);
  set('Minutos', '20', level);
  fireEvent.click(screen.getByLabelText('Activar recompras'));
  fireEvent.click(screen.getByLabelText('Activar add-on'));
  const rebuy = within(screen.getByRole('group', { name: 'Recompras' }));
  set('Importe (€)', '9.50', rebuy);
  set('Fichas', '6000', rebuy);
  expect(screen.getByLabelText('Recompras sin límite')).toBeChecked();
  expect(screen.getByLabelText('Recompras por jugador')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Recompras sin límite'));
  expect(screen.getByLabelText('Recompras por jugador')).toHaveValue(1);
  set('Recompras por jugador', '2');
  chooseOption(rebuy.getByRole('button', { name: /^Hasta el final de/ }), '3');
  expect(screen.getByLabelText('Add-ons sin límite')).not.toBeChecked();
  expect(screen.getByLabelText('Add-ons por jugador')).toHaveValue(1);
  set('Add-ons por jugador', '2');
  click('Quitar nivel 2');
  click('Siguiente');

  // Un premio nuevo empieza en 0 y no deja abrir inscripciones hasta cuadrar el 100 %.
  click('Añadir premio');
  expect(screen.getByLabelText('Puesto 3 (%)')).toHaveValue(0);
  click('Quitar premio');
  set('Puesto 1 (%)', '80');
  click('Abrir inscripciones');
  expect(screen.getByRole('alert')).toHaveTextContent('debe sumar el 100 %');
  set('Puesto 1 (%)', '75');
  set('Puesto 2 (%)', '25');
  click('Abrir inscripciones');
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '2026-11-21',
      {
        buyInCents: 1245,
        startingChips: 8000,
        prizeShares: [75, 25],
        prizeAmounts: null,
        levels: [
          { ...settings.levels[0], ante: 50 },
          { small: 0, big: 0, ante: 0, minutes: 10 },
          { small: 75, big: 150, ante: 10, minutes: 20 },
        ],
        rebuy: { costCents: 950, chips: 6000, limit: 2, throughLevel: 2 },
        addOn: { costCents: 1245, chips: 8000, limit: 2, throughLevel: 3 },
      },
      null,
      null,
    ),
  );
  click('Atrás');
  click('Atrás');
  click('Volver');
  expect(cancel).toHaveBeenCalledOnce();
});

it('sienta a quien llega tarde con la mesa empezada', async () => {
  api.mockResolvedValue(league);
  const change = vi.fn(async (send: () => Promise<PokerLeagueData>) => {
    await send();
    return true;
  });
  const started = { ...session, startedAt: 1 };
  const players = [...league.players, { id: 4, name: 'Bea', guest: false }];
  const { rerender } = render(
    <PokerLateEntry
      league={{ ...league, players }}
      session={started}
      busy={false}
      change={change}
    />,
  );
  click('Añadir jugador');
  click('Sentar a Bea');
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith('/poker/8/sessions/13/attendance', {
      method: 'PUT',
      json: { attending: true, playerId: 4 },
    }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  rerender(
    <PokerLateEntry
      league={{ ...league, owner: false, myPlayerId: 4, players }}
      session={started}
      busy={false}
      change={change}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Unirme a la mesa/ }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith('/poker/8/sessions/13/attendance', {
      method: 'PUT',
      json: { attending: true, playerId: undefined },
    }),
  );
  rerender(
    <PokerLateEntry
      league={{ ...league, owner: false }}
      session={started}
      busy={false}
      change={change}
    />,
  );
  expect(screen.queryByRole('button', { name: /Unirme a la mesa/ })).toBeNull();
  // Con ganador, el servidor ya no deja sentarse solo.
  rerender(
    <PokerLateEntry
      league={{ ...league, owner: false, myPlayerId: 4, players }}
      session={{ ...started, eliminations: [2, 3] }}
      busy={false}
      change={change}
    />,
  );
  expect(screen.queryByRole('button', { name: /Unirme a la mesa/ })).toBeNull();
});

it('añade un descanso tras el corte de recompras para comprar en él', async () => {
  const save = vi.fn().mockResolvedValue(true);
  const three = {
    ...settings,
    levels: [...settings.levels, { ...settings.levels[1], small: 75, big: 150 }],
  };
  render(
    <PokerSettingsForm
      date={date}
      settings={{ ...three, addOn: { costCents: 500, chips: 5000, limit: 1, throughLevel: 2 } }}
      editing={false}
      busy={false}
      onCancel={vi.fn()}
      onSave={save}
    />,
  );
  click('Siguiente');
  fireEvent.click(screen.getByLabelText('Activar recompras'));
  chooseOption(
    within(screen.getByRole('group', { name: 'Recompras' })).getByRole('button', {
      name: /^Hasta el final de/,
    }),
    '1',
  );
  click('Siguiente');
  click('Abrir inscripciones');
  const pause = { small: 0, big: 0, ante: 0, minutes: 10 };
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      date,
      expect.objectContaining({
        levels: [three.levels[0], pause, three.levels[1], pause, three.levels[2]],
        rebuy: expect.objectContaining({ throughLevel: 1 }),
        addOn: expect.objectContaining({ throughLevel: 3 }),
      }),
      null,
      null,
    ),
  );
});

it('al eliminar al penúltimo sube al ganador, pero no a quien lo ve desde otro móvil', () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const live = (eliminations: number[]) => (
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        clock: { level: 0, endsAt: null, remainingMs: 60_000 },
        eliminations,
      }}
      owner
      busy={false}
      serverNow={1_000}
      receivedAt={1_000}
      onCommand={vi.fn().mockResolvedValue(true)}
    />
  );
  const { rerender, unmount } = render(live([]));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar a Paz' }));
  rerender(live([3]));
  expect(scrollTo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar a Luis' }));
  rerender(live([3, 2]));
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  unmount();

  scrollTo.mockClear();
  const other = render(live([3]));
  other.rerender(live([3, 2]));
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
});

it('deja comprar en el descanso que sigue al corte', () => {
  const pause = { small: 0, big: 0, ante: 0, minutes: 10 };
  const extra = { costCents: 500, chips: 5000, limit: null, throughLevel: 1 };
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        clock: { level: 1, endsAt: null, remainingMs: 60_000 },
        settings: {
          ...settings,
          rebuy: extra,
          levels: [settings.levels[0], pause, settings.levels[1]],
        },
      }}
      owner
      busy={false}
      serverNow={1_000}
      receivedAt={Date.now()}
      onCommand={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'Recompra de Ana' })).toBeEnabled();
  expect(screen.getByText(/Hasta el nivel 1 y el descanso/)).toBeInTheDocument();
});

it('marca en la mesa las recompras, los extras y al último ganador', () => {
  const { container } = render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1_000,
        clock: { level: 0, endsAt: null, remainingMs: 1_000 },
      }}
      owner={false}
      busy={false}
      serverNow={1_000}
      receivedAt={1_000}
      lastWinnerIds={[3]}
      onCommand={vi.fn()}
    />,
  );
  const seats = [...container.querySelectorAll('.poker-seats li')];
  expect(seats.map((seat) => Boolean(seat.querySelector('.poker-seat-bullet')))).toEqual([
    false,
    true,
    false,
  ]);
  expect(seats.map((seat) => Boolean(seat.querySelector('.poker-seat-bag')))).toEqual([
    false,
    true,
    false,
  ]);
  expect(seats.map((seat) => Boolean(seat.querySelector('.poker-seat-crown')))).toEqual([
    false,
    false,
    true,
  ]);
});

it('corona en inicio al último ganador y marca compras en los cromos del histórico', () => {
  const closed: PokerSession = {
    ...session,
    id: 12,
    startedAt: 500,
    closedAt: 900,
    results: entries.map((entry, index) => ({
      ...entry,
      place: index === 2 ? 1 : index + 2,
      paidCents: 1000,
      prizeCents: index === 2 ? 2100 : 0,
    })),
  };
  const { container, unmount } = render(
    <MemoryRouter>
      <PokerHome
        league={league}
        current={league.current}
        sessions={[closed]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  const faces = [...container.querySelectorAll('.poker-faces li')];
  expect(faces.map((face) => Boolean(face.querySelector('.poker-seat-crown')))).toEqual([
    false,
    false,
    true,
  ]);
  unmount();

  const history = render(<PokerHistory sessions={[closed]} />);
  const stickers = [...history.container.querySelectorAll('.poker-podium li')];
  const luis = stickers.find((sticker) => sticker.textContent?.includes('Luis'));
  expect(luis?.querySelector('.poker-seat-bullet')).not.toBeNull();
  expect(luis?.querySelector('.poker-seat-bag')).not.toBeNull();
  expect(stickers.filter((sticker) => sticker.querySelector('.poker-seat-bullet'))).toHaveLength(1);
});

it('actualiza el reloj, limita las compras y permite corregir movimientos antes del cierre', async () => {
  vi.useFakeTimers({ now: 1_000 });
  const onCommand = vi.fn().mockResolvedValue(true);
  vi.mocked(confirmAction).mockResolvedValue(true);
  const extra = { costCents: 500, chips: 5000, limit: 1, throughLevel: 1 };
  const active: PokerSession = {
    ...session,
    startedAt: 1_000,
    clock: { level: 0, endsAt: 2_000, remainingMs: 1_000 },
    settings: { ...settings, rebuy: extra, addOn: extra },
  };
  const live = (current: PokerSession) => (
    <PokerLive
      session={current}
      owner
      busy={false}
      serverNow={1_000}
      receivedAt={1_000}
      onCommand={onCommand}
    />
  );
  const { rerender } = render(live(active));
  expect(screen.getByRole('timer')).toHaveTextContent('00:01');
  expect(screen.getByLabelText('Recompras y add-on: quedan 00:01')).toBeInTheDocument();
  click('Pausar');
  click('Siguiente nivel');
  click('Recompra de Ana');
  click('Add-on para Ana');
  expect(screen.getByRole('button', { name: 'Recompra de Luis' })).toBeDisabled();
  click('Eliminar a Paz');
  fireEvent.click(screen.getByText('Corregir'));
  click('Quitar una recompra a Luis (1)');
  click('Quitar un add-on a Luis (1)');
  expect(onCommand.mock.calls).toEqual([
    ['PAUSE'],
    ['NEXT_LEVEL'],
    ['REBUY', 1],
    ['ADD_ON', 1],
    ['ELIMINATE', 3],
    ['UNDO_REBUY', 2],
    ['UNDO_ADD_ON', 2],
  ]);

  act(() => vi.advanceTimersByTime(1_000));
  expect(screen.getByText('Nivel 2')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Recompra de Ana' })).toBeNull();
  rerender(live({ ...active, clock: { level: 0, endsAt: null, remainingMs: 500 } }));
  click('Reanudar');
  expect(onCommand).toHaveBeenLastCalledWith('RESUME');

  rerender(live({ ...active, eliminations: [3, 2] }));
  const names = Array.from(
    document.querySelectorAll('.poker-roster .poker-roster-name strong'),
  ).map((item) => item.textContent);
  expect(names.slice(0, 3)).toEqual(['Ana', 'Luis', 'Paz']);
  click('Quitar la eliminación de Paz');
  expect(onCommand).toHaveBeenLastCalledWith('UNDO_ELIMINATION', 3);
  click('Cerrar torneo');
  vi.useRealTimers();
  const dialog = screen.getByRole('dialog', { name: '¿Cerrar el torneo?' });
  expect(within(dialog).getByLabelText('Dinero para 1.º Ana')).toHaveValue('21');
  expect(within(dialog).getByLabelText('Puntos para 2.º Luis')).toHaveValue('4');
  // Con dinero al lado, cada fila dice de quién es.
  expect(
    [...dialog.querySelectorAll('.poker-payout-player')].map((item) => item.textContent),
  ).toEqual(['Ana', 'Luis']);
  expect(within(dialog).getByRole('status')).toHaveTextContent('Sobran0,00 €Puntos9');
  click('Cerrar y guardar');
  await waitFor(() =>
    expect(onCommand).toHaveBeenLastCalledWith('CLOSE', undefined, {
      prizeShares: [70, 30],
      payouts: [
        { playerId: 1, prizeCents: 2100, points: 5 },
        { playerId: 2, prizeCents: 900, points: 4 },
        { playerId: 3, prizeCents: 0, points: 0 },
      ],
    }),
  );
});

it('con varios torneos programados los enseña en inicio y deja apuntarse al elegido', async () => {
  const wednesday: PokerSession = { ...session, id: 21, date: '2026-11-25', entries: [] };
  const saturday: PokerSession = { ...session, id: 22, date: '2026-11-28', entries: [] };
  const two = { ...league, current: wednesday, upcoming: [wednesday, saturday] };
  const home = render(
    <MemoryRouter>
      <PokerHome
        league={two}
        current={saturday}
        sessions={[]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: /^Próximo torneo: / })).toBeInTheDocument();
  const tabs = within(screen.getByRole('tablist', { name: 'Torneos programados' }));
  expect(tabs.getAllByRole('tab')).toHaveLength(2);
  expect(tabs.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Apuntarme al torneo' }));
  expect(onAttend).toHaveBeenCalledWith(saturday, true);
  expect(screen.getByRole('link', { name: 'Ir a la mesa' })).toHaveAttribute(
    'href',
    '/poker/mesa?torneo=22',
  );
  home.unmount();

  api.mockResolvedValue(two);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/poker/mesa?torneo=22']}>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: /Inscripciones abiertas/ });
  // La asistencia propia se confirma en Inicio, no también en la mesa.
  expect(screen.queryByRole('button', { name: 'Apuntarme al torneo' })).toBeNull();
  // Programar otro torneo se hace desde Inicio, no desde la mesa.
  expect(screen.queryByRole('button', { name: 'Programar otro torneo' })).toBeNull();
});

it('el organizador programa otro torneo desde inicio', async () => {
  const home = render(
    <MemoryRouter>
      <PokerHome
        league={league}
        current={league.current}
        sessions={[]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Programar otro torneo' })).toHaveAttribute(
    'href',
    '/poker/mesa?nuevo=1',
  );
  home.rerender(
    <MemoryRouter>
      <PokerHome
        league={{ ...league, owner: false }}
        current={league.current}
        sessions={[]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('link', { name: 'Programar otro torneo' })).not.toBeInTheDocument();
  home.unmount();

  api.mockImplementation((url: string) => Promise.resolve(url.endsWith('/history') ? [] : league));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/poker/mesa?nuevo=1']}>
        <PokerLeague leagueId="8" view="table" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('heading', { name: 'Preparar torneo' })).toBeInTheDocument();
});

it('guarda asistencia, edita con revisión y cancela un torneo abierto', async () => {
  api.mockResolvedValue(league);
  vi.mocked(confirmAction).mockResolvedValue(true);
  renderLeague();
  await screen.findByRole('heading', { name: /Inscripciones abiertas/ });
  // Desapuntarse se hace en el inicio de la liga, no también en la mesa.
  expect(screen.queryByRole('button', { name: 'Desapuntarme' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Jugadores' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Paz (invitado)' }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith('/poker/8/sessions/13/attendance', {
      method: 'PUT',
      json: { attending: false, playerId: 3 },
    }),
  );
  click('Añadir invitado sin cuenta');
  set('Nombre del jugador', 'Marta');
  click('Añadir');
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith('/poker/8/sessions/13/guests', {
      method: 'POST',
      json: { name: 'Marta' },
    }),
  );

  click('Editar torneo');
  click('Guardar cambios');
  await screen.findByRole('heading', { name: /Inscripciones abiertas/ });
  expect(api).toHaveBeenLastCalledWith('/poker/8/sessions/13', {
    method: 'PUT',
    json: {
      date,
      settings: { ...settings, prizeAmounts: null },
      place: null,
      time: null,
      revision: 2,
    },
  });
  api.mockResolvedValueOnce({ ...league, current: null });
  click('Cancelar torneo');
  await screen.findByRole('heading', { name: 'Próximo torneo' });
  expect(api).toHaveBeenCalledWith('/poker/8/sessions/13/commands', {
    method: 'POST',
    json: { action: 'CANCEL', revision: 2, playerId: undefined },
  });
});

it('calcula porcentajes y neto por participante', () => {
  const won = { ...entries[0], place: 1, paidCents: 1000, prizeCents: 2100 };
  const third = { ...entries[1], place: 3, paidCents: 2000, prizeCents: 0 };
  const past = { ...session, closedAt: 5000, results: [won, third] };
  render(<PokerStatistics sessions={[past]} />);
  const row = () => within(screen.getByRole('row', { name: /Ana/ }));
  statsTab('Rachas');
  expect(row().getByText(/100\s*%/)).toBeVisible();
  statsTab('Compras');
  expect(row().getByText(/100\s*%/)).toBeVisible();
  statsTab('Dinero');
  expect(row().getByText(/^\+11,00\s€$/)).toBeVisible();
});

it('cada pestaña enseña solo sus columnas y vuelve al orden de la clasificación', () => {
  const past = {
    ...session,
    closedAt: 5000,
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 1050 },
      { ...entries[1], place: 2, paidCents: 1000, prizeCents: 950 },
    ],
  };
  render(<PokerStatistics sessions={[past]} />);
  const headers = () => screen.getAllByRole('columnheader').map((header) => header.textContent);
  const first = () => screen.getAllByRole('rowheader')[0];
  expect(headers()).toEqual(['Jugador', 'Puntos', 'Torneos', 'Victorias']);
  statsTab('Dinero');
  expect(headers()).toEqual(['Jugador', 'Premios', 'Neto', 'ROI']);
  expect(screen.getByRole('row', { name: /Ana/ })).toHaveTextContent(/10,50\s€/);
  click('Premios');
  click('Premios');
  expect(first()).toHaveTextContent('Luis');
  statsTab('Podios');
  expect(first()).toHaveTextContent('Ana');
});

it('recorre el histórico torneo a torneo', () => {
  const result = { ...entries[0], place: 1, paidCents: 1000, prizeCents: 1000 };
  const closed = (id: number, date: string) => ({
    ...session,
    id,
    date,
    closedAt: 5000,
    results: [result],
  });
  render(<PokerHistory sessions={[closed(22, '2026-07-18'), closed(21, '2026-07-04')]} />);
  const picker = getSelectMenu('Seleccionar torneo');
  expect(picker).toHaveAttribute('data-value', '22');
  expect(screen.getByRole('button', { name: 'Torneo siguiente' })).toBeDisabled();
  click('Torneo anterior');
  expect(picker).toHaveAttribute('data-value', '21');
  expect(screen.getByRole('region', { name: /sábado, 4 de julio/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Torneo anterior' })).toBeDisabled();
  chooseOption(picker, '22');
  expect(screen.getByRole('region', { name: /sábado, 18 de julio/ })).toBeVisible();
});

it('en los pagos recuerda lo que sobró del bote', () => {
  const closed = {
    ...session,
    id: 23,
    closedAt: 5000,
    leftoverCents: 200,
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 1800 },
      { ...entries[2], place: 2, paidCents: 1000, prizeCents: 0 },
    ],
  };
  render(<PokerHistory sessions={[closed]} />);
  click('Quién paga a quién · 2 pagos');
  // Paz debe 10 €: 8 € a Ana y 2 € al sobrante, para que los pagos cuadren con el bote.
  const [toAna, toLeftover, ...rest] = within(
    screen.getByRole('list', { name: 'Pagos para saldar el torneo' }),
  ).getAllByRole('listitem');
  expect(rest).toEqual([]);
  expect(toAna).toHaveTextContent(`Paz paga a Ana${money(800)}`);
  expect(toLeftover).toHaveTextContent(`Paz paga al sobrante${money(200)}`);
  expect(within(screen.getByRole('dialog')).getByText(/sin repartir/)).toHaveTextContent(
    `Sobran ${money(200)}`,
  );
  // Con el sobrante repartido, Ana cuenta los 20 € enteros en las estadísticas.
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Cuánto cuenta para cada uno' }),
  );
  expect(screen.getByText(/Con el sobrante repartido/)).toHaveTextContent(`Ana ${money(2000)}`);
});

it('abre los pagos en una hoja y deja a la administración corregir o borrar', async () => {
  const closed = {
    ...session,
    id: 22,
    closedAt: 5000,
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 2000 },
      { ...entries[2], place: 2, paidCents: 1000, prizeCents: 0 },
    ],
  };
  const onEdit = vi.fn().mockResolvedValue(true);
  const onDelete = vi.fn().mockResolvedValue(true);
  const { rerender } = render(<PokerHistory sessions={[closed]} />);
  expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Borrar' })).toBeNull();
  click('Quién paga a quién · 1 pago');
  const payments = screen.getByRole('list', { name: 'Pagos para saldar el torneo' });
  expect(payments).toHaveTextContent(`Paz paga a Ana${money(1000)}`);
  click('Cerrar');

  rerender(<PokerHistory sessions={[closed]} admin onEdit={onEdit} onDelete={onDelete} />);
  click('Editar');
  click('Bajar a Ana');
  click('Guardar cambios');
  await waitFor(() =>
    expect(onEdit).toHaveBeenCalledWith(closed, {
      date: closed.date,
      buyInCents: 1000,
      rebuyCostCents: undefined,
      addOnCostCents: undefined,
      standings: [
        { playerId: 3, place: 1, rebuys: 0, addOns: 0, prizeCents: 2000, points: 0 },
        { playerId: 1, place: 2, rebuys: 0, addOns: 0, prizeCents: 0, points: 0 },
      ],
    }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  click('Borrar');
  await waitFor(() => expect(onDelete).toHaveBeenCalledWith(closed));
});

it('dos toques en «Guardar cambios» del histórico guardan una sola vez y sin error', async () => {
  const closed = {
    ...session,
    id: 22,
    startedAt: 1,
    closedAt: 5000,
    eliminations: [3],
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 2000 },
      { ...entries[2], place: 2, paidCents: 1000, prizeCents: 0 },
    ],
  };
  api.mockImplementation(async (path) => (path.includes('/history') ? [closed] : league));
  renderLeague('history');
  fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
  const save = screen.getByRole('button', { name: 'Guardar cambios' });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(1);
});

it('solo muestra el año de los torneos de otros años', () => {
  const result = { ...entries[0], place: 1, paidCents: 1000, prizeCents: 1000 };
  const year = new Date().getFullYear();
  render(
    <PokerHistory
      sessions={[
        { ...session, id: 22, date: `${year}-07-18`, closedAt: 5000, results: [result] },
        { ...session, id: 21, date: `${year - 1}-07-04`, closedAt: 5000, results: [result] },
      ]}
    />,
  );
  const options = optionLabels(getSelectMenu('Seleccionar torneo'));
  expect(options).toEqual([`Torneo 1 · 4 jul ${year - 1}`, 'Torneo 2 · 18 jul']);
  expect(screen.getByRole('region', { name: /, 18 de julio$/ })).toBeVisible();
});

it('reutiliza las reglas del torneo anterior', async () => {
  api.mockImplementation(async (path) =>
    path.endsWith('/history')
      ? [
          { ...session, id: 12, closedAt: 5000, settings: { ...settings, buyInCents: 2500 } },
          // Las cantidades fijas dependían del bote de aquel torneo: no se heredan.
          { ...session, closedAt: 5000, settings: { ...settings, prizeAmounts: [5000, 3000] } },
        ]
      : { ...league, current: null },
  );
  renderLeague();
  const empty = await screen.findByRole('region', { name: 'Próximo torneo' });
  // La mesa libre solo lleva al crupier, el título y el botón.
  expect(empty.querySelector('.crupier-still img')).toBeInTheDocument();
  expect(empty.querySelector('ol')).not.toBeInTheDocument();
  click('Preparar torneo');
  await screen.findByLabelText('Entrada (€)');
  expect(screen.getByLabelText('Entrada (€)')).toHaveValue('10');
  click('Siguiente');
  click('Siguiente');
  expect(screen.getByLabelText('Puesto 1 (%)')).toHaveValue(70);
  click('Abrir inscripciones');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions', {
      method: 'POST',
      json: {
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        settings: { ...settings, prizeAmounts: null },
        place: null,
        time: null,
        creationKey: expect.any(String),
      },
    }),
  );
});

it('copia el formato de cualquier torneo jugado sin tocar la fecha ni heredar importes fijos', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 20));
  const result = { ...entries[0], place: 1, paidCents: 2500, prizeCents: 2500 };
  const older: PokerSettings = {
    ...settings,
    buyInCents: 2500,
    startingChips: 20000,
    rebuy: { costCents: 2000, chips: 15000, limit: 2, throughLevel: 2 },
    prizeShares: [100],
    prizeAmounts: [5000],
    prizePoints: [7],
    levels: [
      { small: 100, big: 200, ante: 25, minutes: 20 },
      { small: 0, big: 0, ante: 0, minutes: 10 },
      { small: 200, big: 400, ante: 50, minutes: 20 },
    ],
  };
  api.mockImplementation(async (path) =>
    path.endsWith('/history')
      ? [
          { ...session, id: 13, date: '2026-11-14', closedAt: 5000, results: [result] },
          {
            ...session,
            id: 12,
            date: '2026-11-07',
            closedAt: 4000,
            settings: older,
            results: [result, { ...result, playerId: 2, place: 2 }],
          },
        ]
      : { ...league, current: null },
  );
  renderLeague();
  await screen.findByRole('region', { name: 'Próximo torneo' });
  click('Preparar torneo');
  await screen.findByLabelText('Entrada (€)');

  // De partida va el último torneo creado, y cada opción se reconoce por fecha, entrada y mesa.
  const picker = getSelectMenu('Copiar formato de');
  expect(picker).toHaveAttribute('data-value', '13');
  expect(optionLabels(picker).map((label) => label.replace(/\s/g, ' '))).toEqual([
    `14 nov · ${money(1000)} · 1 jugador`,
    `7 nov · ${money(2500)} · 2 jugadores`,
  ]);
  click('sáb 21');
  chooseOption(picker, '12');
  expect(screen.getByLabelText('Entrada (€)')).toHaveValue('25');
  expect(screen.getByLabelText('Fichas iniciales')).toHaveValue(20000);
  click('Siguiente');
  expect(screen.getByLabelText('Activar ante')).toBeChecked();
  expect(screen.getByLabelText('Activar recompras')).toBeChecked();
  click('Siguiente');
  expect(screen.getByRole('switch', { name: /Puntos de liga/ })).toBeChecked();
  click('Abrir inscripciones');
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/poker/8/sessions', {
      method: 'POST',
      json: {
        date: '2026-11-21',
        settings: { ...older, prizeAmounts: null },
        place: null,
        time: null,
        creationKey: expect.any(String),
      },
    }),
  );
});

/** La mesa con el reloj en marcha; `clock` la repinta como la deja otro cambio. */
function liveTable(id = session.id) {
  const command = vi.fn().mockResolvedValue(true);
  const table = (clock: PokerSession['clock'], busy = false, edits?: PokerSession['edits']) => (
    <PokerLive
      session={{ ...session, id, startedAt: 1, clock, edits }}
      owner
      busy={busy}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />
  );
  const view = render(table({ level: 0, endsAt: 61_000, remainingMs: 60_000 }));
  const clock = (now: PokerSession['clock'], busy = false) => view.rerender(table(now, busy));
  return { command, view, clock, table };
}
/** Lo abierto ya tiene su entrada en el historial, también tras negarse a cerrar. */
const dialogEntered = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
const stoppedClock = { level: 0, endsAt: null, remainingMs: 59_000 };

it('volver a la mesa sin finalizar, también con «Atrás», reanuda el reloj que se paró', async () => {
  const { command, clock } = liveTable();
  click('Finalizar torneo');
  expect(command).toHaveBeenLastCalledWith('PAUSE');
  clock(stoppedClock);
  click('Volver a la mesa');
  expect(command).toHaveBeenLastCalledWith('RESUME');
  clock({ level: 0, endsAt: 61_000, remainingMs: 59_000 });

  await historySettled();
  command.mockClear();
  click('Finalizar torneo');
  clock(stoppedClock);
  await dialogEntered();
  act(() => window.history.back());
  await waitFor(() => expect(command).toHaveBeenLastCalledWith('RESUME'));
  expect(screen.queryByRole('list', { name: 'Pasos para finalizar' })).toBeNull();
});

it.each([
  ['se para', stoppedClock, ['PAUSE', 'RESUME']],
  ['no se ha podido parar', { level: 0, endsAt: 61_000, remainingMs: 60_000 }, ['PAUSE']],
])(
  '«Atrás» antes de que conteste la pausa vuelve a la mesa al saberse: %s',
  async (_, now, sent) => {
    const { command, clock } = liveTable();
    click('Finalizar torneo');
    clock({ level: 0, endsAt: 61_000, remainingMs: 60_000 }, true);
    await dialogEntered();
    act(() => window.history.back());
    await dialogEntered();
    expect(command).toHaveBeenCalledOnce();
    clock(now);
    expect(screen.queryByRole('list', { name: 'Pasos para finalizar' })).toBeNull();
    expect(command.mock.calls.map(([action]) => action as string)).toEqual(sent);
  },
);

it.each([
  ['lo ha reanudado', { level: 0, endsAt: 90_000, remainingMs: 59_000 }],
  ['lo ha reanudado y parado', { level: 0, endsAt: null, remainingMs: 40_000 }],
  ['ha cambiado de nivel', { level: 1, endsAt: null, remainingMs: 59_000 }],
])('al volver a la mesa no toca el reloj si otro móvil %s', (_, now) => {
  const { command, clock } = liveTable();
  click('Finalizar torneo');
  clock(stoppedClock);
  clock(now);
  click('Volver a la mesa');
  expect(command).toHaveBeenCalledExactlyOnceWith('PAUSE');
});

it('un reloj que ya estaba en pausa sigue en pausa al volver a la mesa', () => {
  const { command, clock } = liveTable();
  clock(stoppedClock);
  click('Finalizar torneo');
  click('Volver a la mesa');
  expect(command).not.toHaveBeenCalled();
});

it('al recargar sigue finalizando con las fichas escritas, y al volver a la mesa se olvidan', () => {
  const first = liveTable();
  click('Finalizar torneo');
  first.clock(stoppedClock);
  click('Contando fichas');
  set('Fichas de Ana', '12000');
  first.view.unmount();

  const again = render(first.table(stoppedClock));
  expect(screen.getByLabelText('Fichas de Ana')).toHaveValue(12000);
  click('Volver a la mesa');
  expect(first.command).toHaveBeenLastCalledWith('RESUME');
  again.unmount();

  render(first.table(stoppedClock));
  expect(screen.getByRole('button', { name: 'Finalizar torneo' })).toBeVisible();
});

it('al recargar no vuelve a finalizar si la mesa ha seguido jugando', () => {
  const { clock, view, table } = liveTable();
  click('Finalizar torneo');
  clock(stoppedClock);
  view.unmount();
  render(table({ level: 0, endsAt: 90_000, remainingMs: 59_000 }));
  expect(screen.getByRole('button', { name: 'Finalizar torneo' })).toBeVisible();
});

it('si otro lo cierra y lo reabre, la mesa no sigue finalizando', () => {
  const { clock, view, table } = liveTable();
  click('Finalizar torneo');
  clock(stoppedClock);
  view.unmount();
  const edit = (at: number, text: string) => ({ at, by: 'Berto', text });
  // Otro cambio cualquiera no lo descarta.
  const again = render(table(stoppedClock, false, [edit(1, 'apuntó una recompra a Ana')]));
  expect(screen.getByRole('button', { name: 'Volver a la mesa' })).toBeVisible();
  again.unmount();
  render(table(stoppedClock, false, [edit(2, 'reabrió el torneo')]));
  expect(screen.getByRole('button', { name: 'Finalizar torneo' })).toBeVisible();
});

it('«Atrás» con el reparto a medio cambiar pregunta antes de perderlo', async () => {
  liveTable();
  click('Cambiar reparto');
  set('Puesto 1 (%)', '60');
  await dialogEntered();
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  act(() => window.history.back());
  await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
  await dialogEntered();
  expect(screen.getByLabelText('Puesto 1 (%)')).toHaveValue(60);
  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  act(() => window.history.back());
  await waitFor(() => expect(screen.queryByLabelText('Puesto 1 (%)')).toBeNull());
});

it.each([
  [null, 'sin límite'],
  [3, 'máx. 3 por jugador'],
])('dice cuántos add-ons admite cada jugador (%s)', (limit, text) => {
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        settings: { ...settings, addOn: { costCents: 500, chips: 5000, limit, throughLevel: 1 } },
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={vi.fn()}
    />,
  );
  expect(screen.getByText(/^Hasta el nivel 1/)).toHaveTextContent(text);
});

it('el torneo elegido en el histórico y la pestaña de Datos siguen al recargar', () => {
  const closed = (id: number): PokerSession => ({ ...session, id, startedAt: 1, closedAt: id });
  const history = <PokerHistory leagueId="8" sessions={[closed(22), closed(21)]} />;
  const first = render(history);
  click('Torneo anterior');
  first.unmount();
  const second = render(history);
  expect(screen.getByRole('button', { name: 'Torneo anterior' })).toBeDisabled();
  second.unmount();

  const past = { ...closed(21), results: [] };
  const played = {
    ...past,
    results: entries.map((entry, index) => ({
      ...entry,
      place: index + 1,
      paidCents: 1000,
      prizeCents: 0,
      points: 0,
    })),
  };
  const stats = <PokerStatistics leagueId="8" sessions={[played]} />;
  const third = render(stats);
  statsTab('Dinero');
  third.unmount();
  render(stats);
  expect(screen.getByRole('tab', { name: 'Dinero' })).toHaveAttribute('aria-selected', 'true');
});

it('finaliza con las fichas de los supervivientes y deja ajustar el reparto antes de guardar', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        eliminations: [3],
        clock: { level: 0, endsAt: null, remainingMs: 1000 },
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Finalizar torneo');
  // La mesa se aparta: solo quedan los pasos del cierre y el formulario de fichas.
  expect(screen.getByRole('list', { name: 'Pasos para finalizar' })).toBeVisible();
  expect(screen.queryByRole('list', { name: 'Jugadores en la mesa' })).toBeNull();
  expect(screen.queryByRole('timer')).toBeNull();
  click('Contando fichas');
  expect(screen.getByRole('button', { name: 'Revisar premios y finalizar' })).toBeDisabled();
  set('Fichas de Ana', '20000');
  expect(screen.getByLabelText('Fichas de Luis', { exact: false })).toHaveValue(10000);
  set('Fichas de Luis', '5000');
  expect(screen.getByRole('button', { name: 'Revisar premios y finalizar' })).toBeDisabled();
  set('Fichas de Luis', '10000');
  click('Revisar premios y finalizar');

  const dialog = screen.getByRole('dialog', { name: '¿Finalizar el torneo?' });
  const status = () => within(dialog).getByRole('status');
  // Pacto entre Ana (20.000) y Luis (10.000): ICM sugiere más dinero a quien tiene más fichas y los
  // puntos, por defecto, a partes iguales.
  expect(within(dialog).getByLabelText('Dinero para 1.º Ana')).toHaveValue('17');
  expect(within(dialog).getByLabelText('Dinero para 2.º Luis')).toHaveValue('13');
  expect(within(dialog).getByLabelText('Puntos para 1.º Ana')).toHaveValue('4,5');
  click('A partes iguales');
  expect(within(dialog).getByLabelText('Dinero para 1.º Ana')).toHaveValue('15');
  set('Dinero para 2.º Luis', '14', within(dialog));
  expect(status()).toHaveTextContent(`Sobran${money(100)}`);
  set('Dinero para 2.º Luis', '16', within(dialog));
  expect(status()).toHaveTextContent(`Te pasas${money(100)}`);
  set('Dinero para 2.º Luis', '14', within(dialog));
  click('Finalizar y guardar');
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith('CLOSE', undefined, {
      finalStacks: [
        { playerId: 1, chips: 20000 },
        { playerId: 2, chips: 10000 },
      ],
      prizeShares: [70, 30],
      payouts: [
        { playerId: 1, prizeCents: 1500, points: 4.5 },
        { playerId: 2, prizeCents: 1400, points: 4.5 },
        { playerId: 3, prizeCents: 0, points: 0 },
      ],
    }),
  );
});

it('sin contar fichas, los que siguen comparten el primer puesto a partes iguales', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        eliminations: [3],
        clock: { level: 0, endsAt: null, remainingMs: 1000 },
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Finalizar torneo');
  expect(screen.getByRole('button', { name: 'Sin contar fichas' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.queryByLabelText('Fichas de Ana')).toBeNull();
  click('Revisar premios y finalizar');
  const dialog = screen.getByRole('dialog', { name: '¿Finalizar el torneo?' });
  expect(within(dialog).queryByRole('button', { name: 'Según fichas (ICM)' })).toBeNull();
  expect(within(dialog).getByLabelText('Dinero para 1.º Ana')).toHaveValue('15');
  expect(within(dialog).getByLabelText('Dinero para 1.º Luis')).toHaveValue('15');
  // Solo se ven los que siguen; el siguiente clasificado se añade si se acuerda darle algo.
  expect(within(dialog).queryByLabelText('Dinero para 3.º Paz')).toBeNull();
  click('Añadir siguiente clasificado');
  expect(within(dialog).getByLabelText('Dinero para 3.º Paz')).toHaveValue('0');
  expect(screen.queryByRole('button', { name: 'Añadir siguiente clasificado' })).toBeNull();
  // Una casilla vacía cuenta como 0 y deja guardar.
  set('Puntos para 1.º Luis', '', within(dialog));
  click('Finalizar y guardar');
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith('CLOSE', undefined, {
      prizeShares: [70, 30],
      payouts: [
        { playerId: 1, prizeCents: 1500, points: 4.5 },
        { playerId: 2, prizeCents: 1500, points: 0 },
        { playerId: 3, prizeCents: 0, points: 0 },
      ],
    }),
  );
});

it('reparte en cantidades fijas durante el juego y avisa del resto', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{ ...session, startedAt: 1, clock: { level: 0, endsAt: null, remainingMs: 1000 } }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Cambiar reparto');
  click('Cantidad (€)');
  expect(screen.getByRole('button', { name: 'Cantidad (€)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  set('Puesto 1 (€)', '15');
  expect(screen.getByText(/Reparto total/)).toHaveTextContent(
    `Reparto total ${money(2400)} de ${money(3000)} · sobran ${money(600)}`,
  );
  expect(screen.queryByText(/se suman al 1/)).toBeNull();
  expect(screen.getByText(/Quedaría/)).toHaveTextContent(`1.º ${money(1500)} · 2.º ${money(900)}`);
  set('Puesto 2 (€)', '20');
  expect(screen.getByRole('button', { name: 'Guardar reparto' })).toBeDisabled();
  set('Puesto 2 (€)', '9.5');
  click('Guardar reparto');
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith('SET_PRIZES', undefined, { prizeAmounts: [1500, 950] }),
  );
});

it('lo que sobra de las cantidades fijas se ve en la mesa y al cerrar, sin dárselo al 1.º', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        clock: { level: 0, endsAt: null, remainingMs: 1000 },
        eliminations: [3, 2],
        settings: { ...settings, prizeAmounts: [1500, 900] },
        prizes: [1500, 900],
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  expect(screen.getByText('Sobran').closest('p')).toHaveTextContent(`Sobran ${money(600)}`);
  // Al pasar a porcentajes se guarda la proporción: 15 y 9 de 24 son 62 y 38 %.
  click('Cambiar reparto');
  click('Porcentaje (%)');
  expect(screen.getByLabelText('Puesto 1 (%)')).toHaveValue(62);
  expect(screen.getByLabelText('Puesto 2 (%)')).toHaveValue(38);
  click('Cancelar');
  click('Cerrar torneo');
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Dinero para 1.º Ana')).toHaveValue('15');
  expect(dialog.getByLabelText('Dinero para 2.º Luis')).toHaveValue('9');
  expect(dialog.getByRole('status')).toHaveTextContent(`Sobran${money(600)}`);
  fireEvent.click(dialog.getByRole('button', { name: 'Cerrar y guardar' }));
  await waitFor(() =>
    expect(command).toHaveBeenLastCalledWith('CLOSE', undefined, {
      prizeAmounts: [1500, 900],
      payouts: [
        expect.objectContaining({ playerId: 1, prizeCents: 1500 }),
        expect.objectContaining({ playerId: 2, prizeCents: 900 }),
        expect.objectContaining({ playerId: 3, prizeCents: 0 }),
      ],
    }),
  );
});

it('cambia el reparto de premios en juego y muestra cómo quedaría', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{ ...session, startedAt: 1, clock: { level: 0, endsAt: null, remainingMs: 1000 } }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Cambiar reparto');
  set('Puesto 1 (%)', '50');
  expect(screen.getByRole('button', { name: 'Guardar reparto' })).toBeDisabled();
  click('Añadir premio');
  set('Puesto 2 (%)', '30');
  set('Puesto 3 (%)', '20');
  expect(screen.getByText(/Quedaría/)).toHaveTextContent('1.º 15,00 € · 2.º 9,00 € · 3.º 6,00 €');
  expect(screen.getByRole('button', { name: 'Añadir premio' })).toBeDisabled();
  click('Guardar reparto');
  await waitFor(() =>
    expect(command).toHaveBeenCalledWith('SET_PRIZES', undefined, { prizeShares: [50, 30, 20] }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Cambiar reparto' })).toBeVisible(),
  );
});

it('si el reparto no se guarda, el editor sigue abierto con lo escrito', async () => {
  const command = vi.fn().mockResolvedValue(false);
  render(
    <PokerLive
      session={{ ...session, startedAt: 1, clock: { level: 0, endsAt: null, remainingMs: 1000 } }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Cambiar reparto');
  set('Puesto 1 (%)', '70');
  set('Puesto 2 (%)', '30');
  click('Guardar reparto');
  await waitFor(() => expect(command).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Guardar reparto' })).toBeVisible();
  expect(screen.getByLabelText('Puesto 2 (%)')).toHaveValue(30);
});

it('no deja cambiar el reparto a quien no organiza', () => {
  render(
    <PokerLive
      session={{ ...session, startedAt: 1, clock: { level: 0, endsAt: null, remainingMs: 1000 } }}
      owner={false}
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={vi.fn()}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Cambiar reparto' })).toBeNull();
});

it('calcula el ultimo jugador y recalcula al corregir los otros importes', () => {
  render(
    <PokerLive
      session={{ ...session, startedAt: 1, clock: { level: 0, endsAt: null, remainingMs: 1000 } }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={vi.fn()}
    />,
  );
  click('Finalizar torneo');
  click('Contando fichas');
  set('Fichas de Ana', '12000');
  expect(screen.getByLabelText('Fichas de Paz')).toHaveValue(null);
  set('Fichas de Luis', '8000');
  expect(screen.getByLabelText('Fichas de Paz')).toHaveValue(10000);
  set('Fichas de Ana', '15000');
  expect(screen.getByLabelText('Fichas de Paz')).toHaveValue(7000);
  set('Fichas de Ana', '30000');
  expect(screen.getByLabelText('Fichas de Paz')).toHaveValue(null);
  expect(screen.getByRole('button', { name: 'Revisar premios y finalizar' })).toBeDisabled();
  set('Fichas de Ana', '22000');
  expect(screen.getByLabelText('Fichas de Paz')).toHaveValue(0);
  expect(screen.getByRole('button', { name: 'Revisar premios y finalizar' })).toBeEnabled();
});

it('abre las acciones desde la foto y respeta permisos y extras disponibles', () => {
  const command = vi.fn().mockResolvedValue(true);
  const live = {
    ...session,
    startedAt: 1,
    eliminations: [3],
    settings: {
      ...settings,
      rebuy: { costCents: 1000, chips: 10000, limit: 1, throughLevel: 1 },
      addOn: { costCents: 1000, chips: 10000, limit: 1, throughLevel: 1 },
    },
    clock: { level: 0, endsAt: null, remainingMs: 1000 },
  };
  const props = {
    session: live,
    owner: true,
    busy: false,
    serverNow: 1000,
    receivedAt: Date.now(),
    onCommand: command,
  };
  const { rerender } = render(<PokerLive {...props} />);
  // Cada acción cierra el panel del jugador: para la siguiente hay que volver a abrirlo.
  const act = (player: string, action: string) => {
    click(`Acciones de ${player}`);
    const panel = within(screen.getByRole('region', { name: `Acciones de ${player}` }));
    fireEvent.click(panel.getByRole('button', { name: action }));
    expect(screen.queryByRole('region', { name: `Acciones de ${player}` })).not.toBeInTheDocument();
  };
  act('Ana', 'Recompra de Ana');
  expect(command).toHaveBeenLastCalledWith('REBUY', 1);
  act('Ana', 'Add-on para Ana');
  expect(command).toHaveBeenLastCalledWith('ADD_ON', 1);
  act('Ana', 'Eliminar a Ana');
  expect(command).toHaveBeenLastCalledWith('ELIMINATE', 1);
  click('Acciones de Luis');
  const limited = within(screen.getByRole('region', { name: 'Acciones de Luis' }));
  // Con el máximo gastado los botones siguen ahí, apagados, para que la fila no cambie.
  expect(limited.getByRole('button', { name: 'Recompra de Luis' })).toBeDisabled();
  expect(limited.getByRole('button', { name: 'Add-on para Luis' })).toBeDisabled();
  click('Acciones de Paz');
  const out = within(screen.getByRole('region', { name: 'Acciones de Paz' }));
  expect(out.queryByRole('button', { name: 'Eliminar a Paz' })).not.toBeInTheDocument();
  expect(out.queryByRole('button', { name: 'Add-on para Paz' })).not.toBeInTheDocument();
  click('Acciones de Paz');
  act('Paz', 'Recompra de Paz');
  expect(command).toHaveBeenLastCalledWith('REBUY', 3);
  act('Paz', 'Quitar la eliminación de Paz');
  expect(command).toHaveBeenLastCalledWith('UNDO_ELIMINATION', 3);
  // Un jugador sin permisos de organizador también apunta recompras y eliminaciones.
  rerender(<PokerLive {...props} owner={false} />);
  act('Ana', 'Eliminar a Ana');
  expect(command).toHaveBeenLastCalledWith('ELIMINATE', 1);
  expect(screen.queryByRole('button', { name: 'Pausar' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reanudar' })).not.toBeInTheDocument();
});

it('deja elegir los puntos de liga de cada puesto y los guarda con el torneo', async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <PokerSettingsForm
      date={date}
      settings={settings}
      editing
      busy={false}
      onCancel={vi.fn()}
      onSave={save}
    />,
  );
  click('Premios');
  expect(screen.queryByLabelText('Puntos de liga del 1.º puesto')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('switch', { name: /^Puntos de liga/ }));
  expect(screen.getByLabelText('Puntos de liga del 1.º puesto')).toHaveValue(5);
  expect(screen.getByLabelText('Puntos de liga del 2.º puesto')).toHaveValue(4);
  set('Puntos de liga del 1.º puesto', '10');
  click('Añadir premio');
  expect(screen.getByLabelText('Puntos de liga del 3.º puesto')).toHaveValue(0);
  click('Quitar premio');
  click('Guardar cambios');
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      date,
      expect.objectContaining({ prizePoints: [10, 4] }),
      null,
      null,
      expect.objectContaining({ date }),
    ),
  );
});

it('desactiva el ante de todos los niveles al guardar y permite recuperarlo antes de guardar', async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <PokerSettingsForm
      date={date}
      settings={{ ...settings, levels: settings.levels.map((level) => ({ ...level, ante: 25 })) }}
      editing
      busy={false}
      onCancel={() => {}}
      onSave={save}
    />,
  );
  click('Ciegas');
  expect(screen.getByLabelText('Activar ante')).toBeChecked();
  fireEvent.click(screen.getByLabelText('Activar ante'));
  expect(screen.queryByRole('spinbutton', { name: 'Ante' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Activar ante'));
  expect(
    screen
      .getAllByRole('spinbutton', { name: 'Ante' })
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(['25', '25']);
  fireEvent.click(screen.getByLabelText('Activar ante'));
  click('Añadir descanso');
  click('Añadir nivel');
  click('Guardar cambios');
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][1].levels.map((level: { ante: number }) => level.ante)).toEqual([
    0, 0, 0, 0,
  ]);
});

it('acumula recompras, add-ons y aplausos por jugador entre torneos cerrados', () => {
  const first = {
    ...session,
    closedAt: 5000,
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 2000, rebuys: 2, addOns: 1 },
      { ...entries[1], place: 2, paidCents: 1000, prizeCents: 0, rebuys: 0, addOns: 0 },
    ],
  };
  const second = { ...first, id: 14, results: [{ ...first.results[0], rebuys: 3, addOns: 1 }] };
  render(<PokerStatistics sessions={[second, first]} />);
  const cell = (name: RegExp, column: string) => {
    const index = screen
      .getAllByRole('columnheader')
      .findIndex((header) => header.textContent === column);
    return within(screen.getByRole('row', { name })).getAllByRole('cell')[index - 1];
  };
  statsTab('Compras');
  expect(cell(/Ana/, 'Recompras')).toHaveTextContent(/^5$/);
  expect(cell(/Ana/, 'Add-ons')).toHaveTextContent(/^2$/);
  expect(cell(/Luis/, 'Recompras')).toHaveTextContent(/^0$/);
  expect(cell(/Luis/, 'Add-ons')).toHaveTextContent(/^0$/);
  // Solo cobra el primero: el segundo se lleva el aplauso.
  statsTab('Podios');
  expect(cell(/Luis/, 'Aplausos')).toHaveTextContent(/^1$/);
  expect(cell(/Ana/, 'Aplausos')).toHaveTextContent(/^0$/);
});

it('en un torneo sin premios nadie se lleva el aplauso', () => {
  const free = {
    ...session,
    closedAt: 5000,
    results: [
      { ...entries[0], place: 1, paidCents: 0, prizeCents: 0, rebuys: 0, addOns: 0 },
      { ...entries[1], place: 2, paidCents: 0, prizeCents: 0, rebuys: 0, addOns: 0 },
    ],
  };
  render(<PokerStatistics sessions={[free]} />);
  statsTab('Podios');
  const index = screen
    .getAllByRole('columnheader')
    .findIndex((header) => header.textContent === 'Aplausos');
  const row = screen.getByRole('row', { name: /Ana/ });
  expect(within(row).getAllByRole('cell')[index - 1]).toHaveTextContent(/^0$/);
});

it('ordena cada columna por su valor y alterna el sentido sin cambiar el podio', () => {
  const ana = { ...entries[0], place: 1, paidCents: 1000, prizeCents: 100, rebuys: 3, addOns: 2 };
  const luis = { ...entries[1], place: 2, paidCents: 100, prizeCents: 900, rebuys: 10, addOns: 0 };
  render(
    <PokerStatistics
      sessions={[
        { ...session, closedAt: 5000, results: [ana, luis] },
        {
          ...session,
          id: 14,
          closedAt: 6000,
          results: [{ ...ana, place: 4, prizeCents: 0, rebuys: 0, addOns: 0 }],
        },
      ]}
    />,
  );
  const podium = screen.getByRole('list', { name: 'Podio de la liga por puntos' }).textContent;
  const order = () =>
    screen
      .getAllByRole('rowheader')
      .map((cell) => cell.querySelector('.poker-player')?.lastChild?.textContent);
  const expected: [string, string, string[]][] = [
    ['General', 'Jugador', ['Ana', 'Luis']],
    ['General', 'Torneos', ['Ana', 'Luis']],
    ['Compras', 'Recompras', ['Luis', 'Ana']],
    ['Compras', 'Add-ons', ['Ana', 'Luis']],
    ['General', 'Victorias', ['Ana', 'Luis']],
    ['Rachas', '% victorias', ['Ana', 'Luis']],
    ['Compras', '% con premio', ['Luis', 'Ana']],
    ['Podios', 'Puesto medio', ['Luis', 'Ana']],
    ['Dinero', 'Premios', ['Luis', 'Ana']],
    ['Dinero', 'Neto', ['Luis', 'Ana']],
  ];
  for (const [tab, label, names] of expected) {
    statsTab(tab);
    click(label);
    expect(order()).toEqual(names);
    expect(screen.getByRole('columnheader', { name: label })).toHaveAttribute(
      'aria-sort',
      label === 'Jugador' || label === 'Puesto medio' ? 'ascending' : 'descending',
    );
    click(label);
    expect(order()).toEqual([...names].reverse());
  }
  // Empatan en podios: en los dos sentidos siguen la clasificación (Luis, mismos puntos en menos torneos).
  statsTab('Podios');
  click('Podios');
  expect(order()).toEqual(['Luis', 'Ana']);
  click('Podios');
  expect(order()).toEqual(['Luis', 'Ana']);
  expect(screen.getByRole('list', { name: 'Podio de la liga por puntos' }).textContent).toBe(
    podium,
  );
});

it('al cerrar el torneo ofrece una propina para el crupier con las formas de apoyar', async () => {
  const live: PokerSession = { ...session, startedAt: 1_000, eliminations: [3, 2] };
  let closed = false;
  api.mockImplementation((url: string, options?: { method?: string }) => {
    if (url === '/poker/8/history')
      return Promise.resolve(
        closed ? [{ ...live, closedAt: 2_000, results: [], leftoverCents: 1_000 }] : [],
      );
    if (options?.method === 'POST') closed = true;
    if (url === '/poker/8/music')
      return Promise.resolve({ organizer: true, searchAvailable: true, items: [] });
    if (options?.method === 'POST') return Promise.resolve({ ...league, current: null });
    return Promise.resolve({ ...league, current: live });
  });
  vi.mocked(confirmAction).mockResolvedValue(true);
  // Como en App: cada sección monta su propia página, así que el aviso tiene que sobrevivir al cambio.
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/poker/mesa']}>
        <Routes>
          <Route
            path="/poker/mesa"
            element={<PokerLeague key="table" leagueId="8" view="table" />}
          />
          <Route
            path="/poker/historico"
            element={<PokerLeague key="history" leagueId="8" view="history" />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar torneo' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar y guardar' }));

  const dialog = await screen.findByRole('dialog', { name: '¿Propina para el crupier?' });
  await waitFor(() => expect(within(dialog).getByText('Os han sobrado del bote')).toBeVisible());
  expect(within(dialog).getByText(money(1000))).toBeVisible();
  expect(within(dialog).getByRole('link', { name: /Revolut/ })).toHaveAttribute(
    'href',
    'https://revolut.me/raclos',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('al reabrir un torneo se abre su mesa aunque haya otros en juego', async () => {
  const closed: PokerSession = { ...session, id: 40, startedAt: 1_000, closedAt: 2_000 };
  const other: PokerSession = { ...session, id: 41, startedAt: 1_000 };
  let reopened = false;
  api.mockImplementation((url: string, options?: { method?: string }) => {
    if (options?.method === 'POST') reopened = true;
    if (url === '/poker/8/history') return Promise.resolve(reopened ? [] : [closed]);
    const upcoming = reopened ? [other, { ...closed, closedAt: null }] : [other];
    return Promise.resolve({ ...league, editor: true, current: other, upcoming });
  });
  vi.mocked(confirmAction).mockResolvedValue(true);
  const Where = () => <p data-testid="where">{useLocation().search}</p>;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/poker/historico']}>
        <Routes>
          <Route path="/poker/mesa" element={<Where />} />
          <Route path="/poker/historico" element={<PokerLeague leagueId="8" view="history" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Reabrir torneo' }));
  expect(await screen.findByTestId('where')).toHaveTextContent('?torneo=40');
});

it('sin torneos cerrados guía los primeros pasos y explica cada sección vacía', () => {
  const onInvite = vi.fn();
  const { unmount } = render(
    <MemoryRouter>
      <PokerHome
        league={{ ...league, current: null, players: [league.players[0]] }}
        current={null}
        sessions={[]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={onInvite}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('region', { name: 'Próximo torneo' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Preparar torneo' })).toHaveAttribute(
    'href',
    '/poker/mesa?nuevo=1',
  );
  expect(screen.getByRole('heading', { name: 'Primeros pasos' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Podio de la liga' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Invitar' }));
  expect(onInvite).toHaveBeenCalledTimes(1);
  unmount();

  render(
    <MemoryRouter>
      <PokerHistory sessions={[]} />
      <PokerStatistics sessions={[]} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Aún no hay torneos cerrados')).toBeInTheDocument();
  expect(screen.getByText('Sin estadísticas todavía')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Ir a la mesa' })).toHaveLength(2);
});

it('en el último torneo muestra a todos los empatados en cabeza, primero quien más neto ganó', () => {
  const tied = {
    ...session,
    closedAt: 5000,
    results: [
      { ...entries[0], place: 1, paidCents: 1000, prizeCents: 1500 },
      { ...entries[1], place: 1, paidCents: 1000, prizeCents: 3000 },
      { ...entries[2], place: 1, paidCents: 2000, prizeCents: 2500 },
    ],
  };
  render(
    <MemoryRouter>
      <PokerHome
        league={league}
        current={league.current}
        sessions={[tied]}
        loading={false}
        busy={false}
        onAttend={onAttend}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText(/^Ganaron/)).toHaveTextContent('Ganaron Luis, Ana y Paz');
});

it('al pulsar un cromo del podio abre el perfil del jugador con sus números en la liga', () => {
  const closed: PokerSession = {
    ...session,
    id: 12,
    startedAt: 500,
    closedAt: 900,
    results: entries.map((entry, index) => ({
      ...entry,
      place: index + 1,
      paidCents: 1000,
      prizeCents: index === 0 ? 2100 : index === 1 ? 900 : 0,
      points: index === 0 ? 5 : index === 1 ? 4 : 0,
    })),
  };
  render(
    <PokerProfiles sessions={[closed]}>
      <PokerStatistics sessions={[closed]} />
    </PokerProfiles>,
  );
  click('Ver el perfil de Ana: 1.º, 5 puntos · 1 victoria');
  const card = screen.getByRole('dialog', { name: 'Perfil de Ana' });
  expect(card).toHaveTextContent('1.º de la liga · 1 victoria');
  expect(within(card).getByText('Neto').nextElementSibling).toHaveTextContent('+11');
  expect(
    within(card).getByRole('list', { name: /Puestos en los últimos torneos/ }),
  ).toHaveTextContent('1.º');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();

  // La foto y el nombre abren el mismo perfil.
  fireEvent.click(screen.getAllByRole('button', { name: 'Ver el perfil de Paz' })[0]);
  expect(screen.getByRole('dialog', { name: 'Perfil de Paz' })).toHaveTextContent('3.º de la liga');
});

it('no parte las ciegas junto al crupier: solo baja de línea el ante, entero', () => {
  const levels = [
    { small: 75, big: 150, ante: 0, minutes: 15 },
    { small: 1000, big: 2000, ante: 300, minutes: 15 },
  ];
  render(
    <PokerLive
      session={{
        ...session,
        settings: { ...settings, levels },
        clock: { level: 0, endsAt: null, remainingMs: 60_000 },
      }}
      owner
      busy={false}
      serverNow={1_000}
      receivedAt={1_000}
      onCommand={vi.fn()}
    />,
  );
  const [current, next, seated] = document.querySelectorAll<HTMLElement>('.poker-wall-metric dd');
  const chunks = (dd: HTMLElement) =>
    Array.from(dd.querySelectorAll('.poker-wall-chunk')).map((item) => item.textContent);
  expect(chunks(current)).toEqual(['75 / 150']);
  expect(chunks(next)).toEqual(['1.000 / 2.000', '· ante 300']);
  expect(next).toHaveTextContent('1.000 / 2.000 · ante 300');
  // El tamaño sale del trozo más largo, y las dos cifras de la pared van a la par.
  expect(next.style.getPropertyValue('--wall-chars')).toBe('13');
  expect(seated.style.getPropertyValue('--wall-chars')).toBe(
    current.style.getPropertyValue('--wall-chars'),
  );
});

it('la portada enseña el plan de la liga y abre sus límites', async () => {
  api.mockImplementation((url: string) => {
    if (url.endsWith('/history')) return Promise.resolve([]);
    return Promise.resolve({
      ...league,
      current: null,
      plan: 'FREE',
      maxEntries: 10,
      music: false,
    });
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <PokerLeague leagueId="8" view="home" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Plan Gratis: ver los límites y los planes' }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Planes del póker' });
  expect(within(dialog).getByText('Hasta 10 jugadores por torneo')).toBeVisible();
});

it('con mucha gente apuntada, inicio enseña los botones antes que las caras y todas las caras a la vista', () => {
  const crowd = Array.from({ length: 11 }, (_, index) => ({
    playerId: 100 + index,
    name: `Jugador ${index + 1}`,
    rebuys: 0,
    addOns: 0,
  }));
  const busy: PokerSession = { ...session, entries: crowd };
  const { container } = render(
    <MemoryRouter>
      <PokerHome
        league={{ ...league, current: busy }}
        current={busy}
        sessions={[]}
        loading={false}
        busy={false}
        onAttend={vi.fn()}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  const actions = container.querySelector('.poker-next-actions')!;
  const faces = screen.getByRole('list', { name: 'Confirmados' });
  expect(actions.compareDocumentPosition(faces) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(faces).getAllByRole('listitem')).toHaveLength(11);
  expect(within(faces).getByText('Jugador 11')).toBeInTheDocument();
  expect(within(faces).queryByRole('button', { name: /Ver los/ })).not.toBeInTheDocument();
});

it('el enlace de un torneo pregunta antes de apuntar y solo apunta al confirmarlo', async () => {
  const attend = vi.fn(() => Promise.resolve());
  render(
    <MemoryRouter>
      <PokerTournamentInviteDialog
        session={{ ...session, entries: entries.slice(0, 2), place: { name: 'VillaPoker' } }}
        capacity={20}
        onAttend={attend}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
  const dialog = screen.getByRole('dialog', { name: 'Te invitan a un torneo' });
  expect(within(dialog).getByText('¿Te apuntas?')).toBeInTheDocument();
  expect(within(dialog).getByText('VillaPoker')).toBeInTheDocument();
  expect(attend).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Me apunto' }));
  expect(attend).toHaveBeenCalledOnce();
});

it('si el torneo está completo no ofrece apuntarse', () => {
  render(
    <MemoryRouter>
      <PokerTournamentInviteDialog
        session={session}
        capacity={session.entries.length}
        onAttend={vi.fn()}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText('Torneo completo')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Me apunto' })).not.toBeInTheDocument();
});

/** El servidor con los torneos que tenga en cada momento; `puts` son los guardados que le llegan. */
function serveTournaments(open: PokerSession[]) {
  const server = { open, puts: [] as { id: number; json: Record<string, unknown> }[] };
  const data = () => ({ ...league, current: server.open[0] ?? null, upcoming: server.open });
  api.mockImplementation(async (path: string, options?: { method?: string; json?: unknown }) => {
    if (path.endsWith('/history')) return [];
    if (options?.method !== 'PUT') return data();
    const id = Number(path.split('/').pop());
    const json = options.json as Record<string, unknown>;
    server.puts.push({ id, json });
    const target = server.open.find((item) => item.id === id);
    if (!target) throw new ApiError(404, 'Torneo no encontrado');
    if (target.revision !== json.revision) throw new ApiError(409, 'El torneo ha cambiado.');
    return data();
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PokerLeague leagueId="8" view="table" />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  /** Lo que hace otra persona; con `live`, llega por el canal en directo. */
  const change = async (next: PokerSession[], live = true) => {
    server.open = next;
    if (live) await act(() => client.invalidateQueries());
  };
  return { server, change };
}

it('si cancelan el torneo que se edita, el formulario se cierra y no pisa el otro', async () => {
  const other = { ...session, id: 14, revision: 7 };
  const { server, change } = serveTournaments([session, other]);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar torneo' }));
  set('Entrada (€)', '33');
  await change([other]);
  expect(await screen.findByText('Ese torneo ya no está abierto')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  expect(server.puts).toEqual([]);
});

it('si lo cancelan sin que llegue el aviso, guardar tampoco pisa el otro', async () => {
  const other = { ...session, id: 14, revision: 7 };
  const { server, change } = serveTournaments([session, other]);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar torneo' }));
  await change([other], false);
  click('Guardar cambios');
  expect(await screen.findByText('Ese torneo ya no está abierto')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull());
  expect(server.puts.map(({ id }) => id)).toEqual([13]);
});

it.each([true, false])(
  'dos editan el mismo torneo: avisa, junta los dos cambios y deja guardar (en directo: %s)',
  async (live) => {
    const { server, change } = serveTournaments([session]);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar torneo' }));
    set('Entrada (€)', '33');
    const theirs = { ...session, revision: 3, settings: { ...settings, startingChips: 5000 } };
    await change([theirs], live);
    click('Guardar cambios');
    expect(
      await screen.findByText('Otra persona ha cambiado el torneo. Revisa y guarda de nuevo.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Fichas iniciales')).toHaveValue(5000));
    expect(screen.getByLabelText('Entrada (€)')).toHaveValue('33');
    const sent = server.puts.length;
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled(),
    );
    click('Guardar cambios');
    await waitFor(() => expect(server.puts).toHaveLength(sent + 1));
    expect(server.puts.at(-1)?.json).toMatchObject({
      revision: 3,
      settings: { buyInCents: 3300, startingChips: 5000 },
    });
  },
);

it('que alguien se apunte mientras se edita no impide guardar', async () => {
  const { server, change } = serveTournaments([session]);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar torneo' }));
  await change([{ ...session, revision: 3, entries: entries.slice(0, 2) }], false);
  click('Guardar cambios');
  await screen.findByRole('heading', { name: /Inscripciones abiertas/ });
  expect(server.puts.map(({ json }) => json.revision)).toEqual([2, 3]);
});

it('cancelar un torneo dice cuántos se habían apuntado', async () => {
  vi.mocked(confirmAction).mockResolvedValue(false);
  serveTournaments([session]);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancelar torneo' }));
  expect(confirmAction).toHaveBeenCalledWith(
    expect.objectContaining({ message: 'Hay 3 apuntados: se borrarán sus inscripciones.' }),
  );
});

it('con los premios fijos por encima del bote, el cierre enseña a los jugadores y deja ajustarlo', async () => {
  const command = vi.fn().mockResolvedValue(true);
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        clock: { level: 0, endsAt: null, remainingMs: 1000 },
        eliminations: [3, 2],
        settings: { ...settings, prizeAmounts: [2500, 900] },
        prizes: [2500, 900],
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={command}
    />,
  );
  click('Cerrar torneo');
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('alert')).toHaveTextContent(
    `Los premios fijos pasan del bote en ${money(400)}.`,
  );
  setValue(dialog.getByLabelText('Dinero para 1.º Ana'), '21');
  expect(dialog.queryByRole('alert')).toBeNull();
  vi.mocked(confirmAction).mockResolvedValue(true);
  fireEvent.click(dialog.getByRole('button', { name: 'Cerrar y guardar' }));
  await waitFor(() => expect(command).toHaveBeenCalled());
  expect(command).toHaveBeenLastCalledWith('CLOSE', undefined, {
    payouts: [
      expect.objectContaining({ playerId: 1, prizeCents: 2100 }),
      expect.objectContaining({ playerId: 2, prizeCents: 900 }),
      expect.objectContaining({ playerId: 3, prizeCents: 0 }),
    ],
  });
});

it('con el dinero cambiado a mano en un torneo según entradas, el cierre propone los puntos de siempre', () => {
  render(
    <PokerLive
      session={{
        ...session,
        startedAt: 1,
        clock: { level: 0, endsAt: null, remainingMs: 1000 },
        eliminations: [3, 2],
        settings: { ...settings, prizeAmounts: [2500], pointsByEntries: true },
        prizes: [2500],
        placePoints: [3, 2],
      }}
      owner
      busy={false}
      serverNow={1000}
      receivedAt={Date.now()}
      onCommand={vi.fn()}
    />,
  );
  click('Cerrar torneo');
  const dialog = within(screen.getByRole('dialog'));
  // Lo que sobra (5 €) queda aparte: no se suma al primero.
  expect(dialog.getByLabelText('Dinero para 1.º Ana')).toHaveValue('25');
  expect(
    ['1.º Ana', '2.º Luis', '3.º Paz']
      .map((who) => dialog.getByLabelText(`Puntos para ${who}`))
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(['4', '3', '1']);
});

it('dos empatados en cabeza salen los dos primeros en el podio de Datos', () => {
  const tied = {
    ...session,
    closedAt: 2,
    results: [1, 2].map((playerId) => ({
      playerId,
      name: ['Ana', 'Luis'][playerId - 1],
      rebuys: 0,
      addOns: 0,
      place: 1,
      paidCents: 1000,
      prizeCents: 1000,
      points: 4,
    })),
  };
  render(
    <MemoryRouter>
      <PokerStatistics sessions={[tied]} />
    </MemoryRouter>,
  );
  const podium = within(screen.getByRole('list', { name: 'Podio de la liga por puntos' }));
  expect(podium.getAllByText('1.º')).toHaveLength(2);
});

it('recargar tras perder la respuesta reintenta el mismo torneo y avisa si no entró lo último', async () => {
  const opened = { ...session, id: 14, revision: 1, entries: [] };
  const posts: { creationKey?: string }[] = [];
  let answer = league;
  api.mockImplementation((url: string, options?: { method?: string; json?: unknown }) => {
    if (options?.method === 'POST') {
      posts.push(options.json as { creationKey?: string });
      answer = { ...league, upcoming: [session, opened] };
      if (posts.length === 1) return Promise.reject(new Error('Sin conexión'));
    }
    return Promise.resolve(url.endsWith('/history') ? [] : answer);
  });
  const Address = () => <output>{useLocation().search}</output>;
  const show = () =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/poker/mesa?nuevo=1']}>
          <PokerLeague leagueId="8" view="table" />
          <Address />
          <Toaster />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  const first = show();
  await screen.findByRole('heading', { name: 'Preparar torneo' });
  click('Siguiente');
  click('Siguiente');
  click('Abrir inscripciones');
  await waitFor(() => expect(posts).toHaveLength(1));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Abrir inscripciones' })).toBeEnabled(),
  );
  first.unmount();

  show();
  setValue(await screen.findByLabelText('Redondear a (€)'), '5');
  click('Abrir inscripciones');
  expect(await screen.findByText('?torneo=14')).toBeInTheDocument();
  expect(posts[1].creationKey).toBe(posts[0].creationKey);
  expect(
    await screen.findByText('El torneo ya estaba abierto: revisa si tiene tus últimos cambios.'),
  ).toBeInTheDocument();
  expect(sessionStorage).toHaveLength(0);
});

it('el último torneo es el último que se cerró, aunque otro tenga una fecha posterior', () => {
  const played = (id: number, closedAt: number, name: string) => ({
    ...session,
    id,
    closedAt,
    results: [
      {
        playerId: id,
        name,
        rebuys: 0,
        addOns: 0,
        place: 1,
        paidCents: 0,
        prizeCents: 0,
        points: 1,
      },
    ],
  });
  // El histórico llega por fecha: el que se cerró después va el segundo.
  const sessions = [played(21, 100, 'Eva'), played(20, 200, 'Dani')];
  const history = render(
    <MemoryRouter>
      <PokerHistory sessions={sessions} reopenId={20} onReopen={vi.fn()} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('list', { name: 'Podio del torneo' })).toHaveTextContent('Dani');
  expect(screen.getByRole('button', { name: /Reabrir/ })).toBeInTheDocument();
  history.unmount();
  render(
    <MemoryRouter>
      <PokerHome
        league={league}
        current={null}
        sessions={sessions}
        loading={false}
        busy={false}
        onAttend={vi.fn()}
        onRetry={vi.fn()}
        onInvite={vi.fn()}
        onInviteTournament={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText(/^Ganó/)).toHaveTextContent('Ganó Dani');
});

it('si falla al abrir inscripciones lo dice en el formulario y luego va al torneo propio', async () => {
  const mine = { ...session, id: 14, entries: [] };
  const theirs = { ...mine, id: 15 };
  let posts = 0;
  api.mockImplementation((url: string, options?: { method?: string }) => {
    if (options?.method === 'POST') {
      posts += 1;
      if (posts === 1) return Promise.reject(new Error('Sin conexión'));
      // Entretanto, otro organizador ha abierto el suyo, que va antes.
      return Promise.resolve({ ...league, upcoming: [session, theirs, mine], openedId: 14 });
    }
    return Promise.resolve(url.endsWith('/history') ? [] : league);
  });
  const Address = () => <output>{useLocation().search}</output>;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/poker/mesa?nuevo=1']}>
        <PokerLeague leagueId="8" view="table" />
        <Address />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const form = (await screen.findByRole('heading', { name: 'Preparar torneo' })).closest('form')!;
  click('Siguiente');
  click('Siguiente');
  click('Abrir inscripciones');
  expect(await within(form).findByRole('alert')).toHaveTextContent('Sin conexión');
  expect(screen.getAllByText('Sin conexión')).toHaveLength(1);
  click('Abrir inscripciones');
  expect(await screen.findByText('?torneo=14')).toBeInTheDocument();
});

it('si se pierde la respuesta al abrir inscripciones, el reintento es el mismo torneo', async () => {
  const opened = { ...session, id: 14, entries: [] };
  const posts: { creationKey?: string }[] = [];
  let league14 = league;
  api.mockImplementation((url: string, options?: { method?: string; json?: unknown }) => {
    if (options?.method === 'POST') {
      posts.push(options.json as { creationKey?: string });
      league14 = { ...league, upcoming: [session, opened] };
      if (posts.length === 1) return Promise.reject(new Error('Sin conexión'));
    }
    return Promise.resolve(url.endsWith('/history') ? [] : league14);
  });
  const Address = () => <output>{useLocation().search}</output>;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/poker/mesa?nuevo=1']}>
        <PokerLeague leagueId="8" view="table" />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Preparar torneo' });
  click('Siguiente');
  click('Siguiente');
  click('Abrir inscripciones');
  await waitFor(() => expect(posts).toHaveLength(1));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Abrir inscripciones' })).toBeEnabled(),
  );
  click('Abrir inscripciones');

  expect(await screen.findByText('?torneo=14')).toBeInTheDocument();
  expect(posts[0].creationKey).toEqual(expect.any(String));
  expect(posts[1].creationKey).toBe(posts[0].creationKey);
});

it('la mesa no salta a otro torneo que pasa por delante mientras el que se ve siga abierto', async () => {
  const mine: PokerSession = { ...session, id: 14, startedAt: 1, clock: stoppedClock };
  const other: PokerSession = { ...mine, id: 13, time: '10:00' };
  const { change } = serveTournaments([mine]);
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar reparto' }));
  set('Puesto 1 (%)', '60');
  await change([other, mine]);
  expect(await screen.findByRole('tab', { name: /10:00/ })).toHaveAttribute(
    'aria-selected',
    'false',
  );
  expect(screen.getByLabelText('Puesto 1 (%)')).toHaveValue(60);
  // Cerrado el que se veía, sale el otro.
  await change([other]);
  await waitFor(() => expect(screen.queryByLabelText('Puesto 1 (%)')).toBeNull());
  expect(screen.getByRole('timer')).toBeInTheDocument();
});
