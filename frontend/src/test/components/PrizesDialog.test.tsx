import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrizesDialog from '../../components/league/prizes/PrizesDialog';
import { ApiError } from '../../services/apiError';
import type { Group } from '../../types/api';
import { confirmAction } from '../../utils/confirmAction';

const api = vi.hoisted(() => ({
  fetchLeaguePrizes: vi.fn(),
  saveLeaguePrizes: vi.fn(),
  removeLeaguePrizes: vi.fn(),
  addCashMove: vi.fn(),
  removeCashMove: vi.fn(),
  fetchMyLeagueSummaries: vi.fn(),
  fetchGroupMembers: vi.fn(),
  fetchLeaderboardMatchdays: vi.fn(),
}));
const row = (id: number, name: string) => ({ id, userId: id, name, total: 0, pending: false });
const day = (number: number, finished: boolean, pointsByPrediction: Record<string, number>) => ({
  label: `Jornada ${number}`,
  date: finished ? '2020-01-01T20:00:00' : '2999-01-01T20:00:00',
  finished,
  current: number === 2,
  matchCount: 10,
  pointsByPrediction,
});

vi.mock('../../services/api', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(
  () =>
    ({
      leaderboardData: [row(1, 'Ana'), row(2, 'Luis')],
      loadingLeaderboard: false,
      leagueKind: 'matchday',
      isAuthenticated: false,
    }) as never,
);

const defaultState = appState.getMockImplementation()!;

const league = { id: 9, name: 'Porra', poolFormat: 'MATCH_DAY' } as Group;
const config = {
  feeCents: 500,
  roundsPerPayment: 2,
  fromRound: null,
  toRound: null,
  roundPercent: 100,
  shares: [100],
  excluded: {},
};
const setup = (administers: boolean, onClose = vi.fn()) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PrizesDialog league={league} administers={administers} onClose={onClose} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchGroupMembers.mockResolvedValue([]);
  api.fetchLeaderboardMatchdays.mockResolvedValue([day(1, true, { 1: 9 }), day(2, false, {})]);
  api.saveLeaguePrizes.mockImplementation((_id, saved) => Promise.resolve({ config: saved }));
});

it('quien administra pone los premios y ve quién va ganando', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config: null, version: 0 });
  setup(true);
  const save = await screen.findByRole('button', { name: 'Guardar' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Cuota por persona'), { target: { value: '1,50' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Cada jornada', selected: false }));
  fireEvent.click(save);
  await waitFor(() =>
    expect(api.saveLeaguePrizes).toHaveBeenCalledWith(
      9,
      {
        ...config,
        feeCents: 150,
        roundsPerPayment: 1,
        fromRound: 'Jornada 2',
        // Pagando cada jornada se lleva un saldo por persona.
        wallet: {
          from: 'Jornada 2',
          prizesToWallet: true,
          mustHaveFunds: false,
          carryPrizes: true,
          opening: null,
        },
      },
      0,
    ),
  );
  expect(await screen.findByRole('tab', { name: 'Saldos' })).toBeInTheDocument();
});

it('un reparto que suma 100 con un puesto a 0 dice por qué no se puede guardar', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config: null, version: 0 });
  setup(true);
  fireEvent.change(await screen.findByLabelText('Cuota por persona'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('tab', { name: '1.º a 3.º' }));
  const save = screen.getByRole('button', { name: 'Guardar' });
  expect(save).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  ['70', '30', '0'].forEach((value, index) =>
    fireEvent.change(screen.getByLabelText(`Porcentaje del ${index + 1}.º`), { target: { value } }),
  );
  expect(save).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Cada puesto, del 1 al 100 %');
});

it('cerrar con algo escrito sin guardar pregunta antes; sin nada escrito, no', async () => {
  const onClose = vi.fn();
  api.fetchLeaguePrizes.mockResolvedValue({ config: null, version: 0 });
  setup(true, onClose);
  const fee = await screen.findByLabelText('Cuota por persona');
  const close = () => fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  fireEvent.change(fee, { target: { value: '12' } });
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  close();
  await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
  expect(onClose).not.toHaveBeenCalled();
  expect(fee).toHaveValue('12');

  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  close();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

  fireEvent.change(fee, { target: { value: '' } });
  close();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  expect(confirmAction).toHaveBeenCalledTimes(2);
});

it('un miembro ve los premios sin poder cambiarlos', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config, version: 1 });
  setup(false);
  const winning = await screen.findByRole('region', { name: 'Quién va ganando' });
  expect(within(winning).getByText('Ana')).toBeInTheDocument();
  expect(within(winning).getByText(/^5\s€$/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Configurar los premios' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /elegir quién juega/ })).not.toBeInTheDocument();
});

it('quien administra quita del bote a quien no juega', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config, version: 1 });
  setup(true);
  fireEvent.click(await screen.findByRole('button', { name: /elegir quién juega/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Luis' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar (1)' }));
  await waitFor(() =>
    expect(api.saveLeaguePrizes).toHaveBeenCalledWith(
      9,
      { ...config, excluded: { 'Jornada 1': ['u2'] } },
      1,
    ),
  );
});

it('sin premios puestos, un miembro lo ve dicho', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config: null, version: 0 });
  setup(false);
  expect(await screen.findByText(/todavía no ha puesto premios/)).toBeInTheDocument();
});

it('un empate que no se puede partir igual enseña lo que cobra cada uno, sin «c/u»', async () => {
  const state = defaultState();
  appState.mockImplementation(() => ({
    ...state,
    leaderboardData: [row(1, 'Ana'), row(2, 'Luis'), row(3, 'Sara')] as never,
  }));
  api.fetchLeaderboardMatchdays.mockResolvedValue([day(1, true, { 1: 9, 2: 9 })]);
  api.fetchLeaguePrizes.mockResolvedValue({ config: { ...config, feeCents: 101 } });
  setup(false);
  const prizes = await screen.findByRole('list', { name: 'Premios' });
  expect(within(prizes).getByText(/^1,52\s€ \/ 1,51\s€$/)).toBeInTheDocument();
  appState.mockImplementation(defaultState);
});

describe('con dos administradores a la vez', () => {
  /** El servidor ya tiene lo de la otra persona: la versión 1 no vale y la 2 sí. */
  const otherSaved = (theirs: Partial<typeof config> | null) => {
    api.fetchLeaguePrizes
      .mockResolvedValueOnce({ config, version: 1 })
      .mockResolvedValue(
        theirs ? { config: { ...config, ...theirs }, version: 2 } : { config: null, version: 0 },
      );
    api.saveLeaguePrizes.mockImplementation((_id, saved, version) =>
      version === 1
        ? Promise.reject(new ApiError(409, 'Otra persona ha cambiado los premios.'))
        : Promise.resolve({ config: saved, version: 3 }),
    );
  };
  const lastSaved = () => api.saveLeaguePrizes.mock.lastCall;
  const openForm = async () => {
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar los premios' }));
  };
  const fee = () => screen.getByLabelText('Cuota por persona');
  const save = () => fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));

  it('la cuota de uno no borra el reparto ni los jugadores del otro', async () => {
    otherSaved({ shares: [70, 30], excluded: { 'Jornada 1': ['u2'] } as never });
    await openForm();
    fireEvent.change(fee(), { target: { value: '7' } });
    save();
    await screen.findByText('Bote');
    expect(lastSaved()).toEqual([
      9,
      expect.objectContaining({
        feeCents: 700,
        shares: [70, 30],
        excluded: { 'Jornada 1': ['u2'] },
      }),
      2,
    ]);
  });

  it('si los dos cambian la cuota avisa, enseña la nueva y conserva lo demás', async () => {
    otherSaved({ feeCents: 1000 });
    await openForm();
    fireEvent.change(fee(), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('tab', { name: '1.º y 2.º' }));
    save();
    await waitFor(() => expect(fee()).toHaveValue('10'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Otra persona'));
    expect(screen.getByLabelText('Porcentaje del 1.º')).toHaveValue('70');
    expect(api.saveLeaguePrizes).toHaveBeenCalledTimes(1);
    save();
    await screen.findByText('Bote');
    expect(lastSaved()).toEqual([
      9,
      expect.objectContaining({ feeCents: 1000, shares: [70, 30] }),
      2,
    ]);
  });

  it('si la otra persona los ha quitado, avisa y no pierde lo escrito', async () => {
    otherSaved(null);
    await openForm();
    fireEvent.change(fee(), { target: { value: '7' } });
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(fee()).toHaveValue('7');
  });

  it('quitar a una persona no devuelve al bote a la que ha quitado el otro', async () => {
    const state = defaultState();
    appState.mockImplementation(() => ({
      ...state,
      leaderboardData: [row(1, 'Ana'), row(2, 'Luis'), row(3, 'Sara')] as never,
    }));
    otherSaved({ feeCents: 900, excluded: { 'Jornada 1': ['u2'] } as never });
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: /elegir quién juega/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sara' }));
    save();
    await screen.findByText('Bote');
    expect(lastSaved()).toEqual([
      9,
      expect.objectContaining({ feeCents: 900, excluded: { 'Jornada 1': ['u2', 'u3'] } }),
      2,
    ]);
    appState.mockImplementation(defaultState);
  });

  it('si ha cambiado qué jornadas cubre el pago, la lista no se guarda en otro', async () => {
    otherSaved({ roundsPerPayment: 1 });
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: /elegir quién juega/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Luis' }));
    save();
    expect(await screen.findByText('Bote')).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Otra persona'));
    expect(api.saveLeaguePrizes).toHaveBeenCalledTimes(1);
  });
});

it('cambiar la cuota a mitad apunta la de los pagos terminados y enseña la suya en cada uno', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({
    config: { ...config, roundsPerPayment: 1 },
    version: 1,
  });
  setup(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Configurar los premios' }));
  fireEvent.change(screen.getByLabelText('Cuota por jornada'), { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(await screen.findByRole('tab', { name: 'Por jornada' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Por jornada' }));
  expect(await screen.findByRole('button', { name: /^2 × 5\s€/ })).toBeInTheDocument();
  expect(api.saveLeaguePrizes.mock.lastCall?.[1].previous).toEqual([
    { through: 'Jornada 1', feeCents: 500, roundsPerPayment: 1, roundPercent: 100, shares: [100] },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente jornada' }));
  expect(screen.getByRole('button', { name: /^2 × 7\s€/ })).toBeInTheDocument();
});

describe('el resumen de los ajustes', () => {
  /** Cinco jornadas, acabadas las dos primeras, y tres personas. */
  const openForm = async (over: object) => {
    const state = defaultState();
    appState.mockImplementation(() => ({
      ...state,
      leaderboardData: [row(1, 'Ana'), row(2, 'Luis'), row(3, 'Sara')] as never,
    }));
    api.fetchLeaderboardMatchdays.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) => day(n, n < 3, n < 3 ? { 1: 9 } : {})),
    );
    api.fetchLeaguePrizes.mockResolvedValue({ config: { ...config, ...over }, version: 1 });
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar los premios' }));
  };
  const summary = () => screen.getByText(/^Bote \d/).textContent?.replace(/\s/g, ' ');
  afterEach(() => {
    appState.mockImplementation(defaultState);
  });

  it('cuenta a quien juega el pago que viene, no a toda la liga', async () => {
    await openForm({ excluded: { 'Jornada 3': ['u3'] } });
    expect(summary()).toBe('Bote 10 € · 5 € por jornada');
    fireEvent.change(screen.getByLabelText('Cuota por persona'), { target: { value: '8' } });
    expect(summary()).toBe('Bote 16 € · 8 € por jornada');
  });

  it('reparte entre las jornadas que quedan, sin las de los pagos anteriores', async () => {
    await openForm({});
    fireEvent.click(screen.getByRole('tab', { name: 'Una vez' }));
    // Quedan la 3, la 4 y la 5.
    expect(summary()).toBe('Bote 15 € · 5 € por jornada');
    fireEvent.click(screen.getByRole('tab', { name: 'Las dos' }));
    expect(summary()).toBe('Bote 15 € · 2,50 € por jornada · 7,50 € al final');
  });

  it('con un número de jornadas sin sentido no calcula nada', async () => {
    await openForm({});
    fireEvent.change(screen.getByRole('textbox', { name: 'Jornadas por pago' }), {
      target: { value: '-3' },
    });
    expect(screen.queryByText(/^Bote \d/)).not.toBeInTheDocument();
  });
});

it.each(['fetchLeaguePrizes', 'fetchGroupMembers', 'fetchLeaderboardMatchdays'] as const)(
  'si falla %s no enseña cuentas a medias: avisa y se puede reintentar',
  async (call) => {
    api.fetchLeaguePrizes.mockResolvedValue({ config, version: 1 });
    api[call].mockRejectedValueOnce(new ApiError(500, 'Error'));
    setup(true);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.queryByText('Bote')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByText('Bote')).toBeInTheDocument();
  },
);

it('quien se fue de la liga sigue cobrando el pago que ya había acabado', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({
    config: { ...config, roundsPerPayment: 1 },
    version: 1,
    leavers: [{ key: 'u7', name: 'Marta', points: { 'Jornada 1': 12 } }],
  });
  setup(false);
  const winning = await screen.findByRole('region', { name: 'Quién va ganando' });
  expect(within(winning).getByText('Marta')).toBeInTheDocument();
  expect(within(winning).getByText(/^15\s€$/)).toBeInTheDocument();
});

it.each([
  ['si va bien se cierra', true],
  ['si falla sigue abierta', false],
])('cerrar mientras se guarda espera sin preguntar: %s', async (_, works) => {
  api.fetchLeaguePrizes.mockResolvedValue({ config, version: 1 });
  let finish = () => {};
  api.saveLeaguePrizes.mockImplementation(
    (_id, saved) =>
      new Promise((resolve, reject) => {
        finish = () => (works ? resolve({ config: saved }) : reject(new ApiError(503, 'caído')));
      }),
  );
  const onClose = vi.fn();
  setup(true, onClose);
  fireEvent.click(await screen.findByRole('button', { name: 'Configurar los premios' }));
  fireEvent.change(screen.getByLabelText('Cuota por persona'), { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(api.saveLeaguePrizes).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  expect(onClose).not.toHaveBeenCalled();

  finish();
  if (works) await waitFor(() => expect(onClose).toHaveBeenCalled());
  else {
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Cuota por persona')).toHaveValue('7');
  }
  expect(confirmAction).not.toHaveBeenCalled();
});

it('en «Todo» sale también quien ha puesto dinero y no ha ganado nada', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({
    config: { ...config, roundsPerPayment: 1 },
    version: 1,
  });
  api.fetchLeaderboardMatchdays.mockResolvedValue([
    day(1, true, { 1: 9 }),
    day(2, true, { 1: 9 }),
    day(3, false, {}),
  ]);
  setup(false);
  fireEvent.click(await screen.findByRole('tab', { name: 'Todo' }));
  const going = screen.getByRole('region', { name: 'Quién va ganando' });
  expect(within(going).getByText('Ana')).toBeInTheDocument();
  expect(within(going).getByText('Luis')).toBeInTheDocument();
});

describe('con un saldo por persona', () => {
  const wallet = {
    from: 'Jornada 1',
    prizesToWallet: true,
    mustHaveFunds: false,
    carryPrizes: true,
    opening: null,
  };
  const saved = { config: { ...config, feeCents: 100, roundsPerPayment: 1, wallet }, version: 1 };
  const cash = (id: number, key: string, cents: number) => ({
    id,
    key,
    cents,
    at: '2019-12-31T10:00:00Z',
  });

  it('apunta lo que da quien debe, y se puede quitar', async () => {
    api.fetchLeaguePrizes.mockResolvedValue(saved);
    api.addCashMove.mockResolvedValue({ ...saved, moves: [cash(5, 'u2', 100)] });
    api.removeCashMove.mockResolvedValue({ ...saved, moves: [] });
    vi.mocked(confirmAction).mockResolvedValue(true);
    setup(true);
    // Luis pagó la primera jornada sin tener saldo; Ana la ganó.
    fireEvent.click(await screen.findByRole('button', { name: /Luis.*Debe/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Lo que debe/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    expect(await screen.findByText('Ha puesto')).toBeInTheDocument();
    expect(api.addCashMove).toHaveBeenCalledWith(9, {
      key: 'u2',
      cents: 100,
      requestId: expect.any(String),
    });
    fireEvent.click(screen.getByRole('button', { name: /^Quitar: Ha puesto/ }));
    await waitFor(() => expect(api.removeCashMove).toHaveBeenCalledWith(9, 5));
    await waitFor(() => expect(screen.queryByText('Ha puesto')).not.toBeInTheDocument());
  });

  it('lo que se paga a alguien se apunta en negativo', async () => {
    api.fetchLeaguePrizes.mockResolvedValue({ ...saved, moves: [cash(5, 'u1', 300)] });
    api.addCashMove.mockResolvedValue(saved);
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: /Ana/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Le pago' }));
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() =>
      expect(api.addCashMove).toHaveBeenCalledWith(
        9,
        expect.objectContaining({ key: 'u1', cents: -200 }),
      ),
    );
  });

  it('pausa a quien no va a jugar y lo devuelve', async () => {
    api.fetchLeaguePrizes.mockResolvedValue(saved);
    setup(true);
    fireEvent.click(await screen.findByRole('button', { name: /Luis/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Vuelve a jugar' }));
    expect(await screen.findByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    expect(api.saveLeaguePrizes.mock.calls.map(([, sent]) => sent.excluded['Jornada 2'])).toEqual([
      ['u2'],
      [],
    ]);
  });

  it('un miembro ve los saldos sin poder apuntar', async () => {
    api.fetchLeaguePrizes.mockResolvedValue(saved);
    setup(false);
    expect(await screen.findByRole('list', { name: 'Saldos' })).toHaveTextContent('Luis');
    expect(screen.queryByRole('button', { name: /Luis/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configurar los premios' })).toBeNull();
  });
});
