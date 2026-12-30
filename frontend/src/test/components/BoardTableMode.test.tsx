import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import TableMode from '../../components/board/table/TableMode';
import { seating, tableTool } from '../../components/board/table/tableTools';
import type { BoardMatch, BoardRules } from '../../services/endpoints/board';
import { finished, match, names } from '../boardFixtures';

const actions = (overrides: Partial<SheetActions> = {}): SheetActions => ({
  busy: false,
  add: vi.fn().mockResolvedValue(true),
  edit: vi.fn().mockResolvedValue(true),
  remove: vi.fn().mockResolvedValue(true),
  finish: vi.fn(),
  settle: vi.fn().mockResolvedValue(true),
  reopen: vi.fn(),
  rematch: vi.fn(),
  newGame: vi.fn(),
  share: vi.fn(),
  watchLink: vi.fn(),
  deleteMatch: vi.fn(),
  draftFields: vi.fn(),
  saveFields: vi.fn(),
  ...overrides,
});

/** Una partida recién empezada, con dos o tres sentados. */
function game(
  gameName: string,
  sheet: BoardMatch['sheet'],
  rules: BoardRules = {},
  seats = 2,
): BoardMatch {
  const base = match(sheet, rules, { gameName, entries: [] });
  return {
    ...base,
    sides: base.sides.slice(0, seats),
    state: {
      ...base.state,
      leaderSideIds: [],
      sides: base.state.sides.slice(0, seats).map((side) => ({
        ...side,
        total: 0,
        current: 0,
        wins: 0,
        eliminated: false,
        toTarget: rules.target ?? null,
      })),
    },
  };
}

const magic = () => game('Magic: The Gathering', 'VERSUS', { target: 2 });
const commander = () => game('Magic: Commander', 'ROUND_POINTS', { mode: 'ELIMINATION' }, 3);
const mus = () =>
  game('Mus', 'SETS', {
    setPoints: 40,
    target: 2,
    fields: [{ key: 'ordagos', label: 'Órdagos ganados', scope: 'ROUND', type: 'NUMBER' }],
  });

function open(shown: BoardMatch, sheet = actions(), onClose = vi.fn()) {
  const table = (now: BoardMatch) => (
    <TableMode
      tool={tableTool(now)!}
      match={now}
      label={(side) => names.get(side.playerIds[0])!}
      actions={sheet}
      onClose={onClose}
    />
  );
  const view = render(table(shown));
  return { sheet, onClose, show: (now: BoardMatch) => view.rerender(table(now)) };
}

const tap = (name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name }));
};
const seat = (name: string) => screen.getByRole('region', { name });
const saved = (sheet: SheetActions) => vi.mocked(sheet.add).mock.calls[0][0];

/** La mesa se queda quieta: ya se puede preguntar quién cae. */
const quiet = () => act(() => vi.advanceTimersByTime(2100));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => vi.useRealTimers());

describe('con qué se juega a pantalla completa', () => {
  it('cada juego trae su aparato', () => {
    expect(tableTool(magic())).toMatchObject({ kind: 'LIFE', start: 20, poison: true });
    expect(tableTool(commander())).toMatchObject({ start: 40, commander: true });
    expect(tableTool(game('Yu-Gi-Oh!', 'VERSUS'))).toMatchObject({ start: 8000, step: 100 });
    expect(tableTool(game('Disney Lorcana', 'VERSUS'))).toMatchObject({ start: 0, goal: 20 });
    expect(tableTool(mus())).toMatchObject({ kind: 'TALLY', stones: true, hand: true });
    expect(tableTool(game('Chinchón', 'ROUND_POINTS'))).toMatchObject({
      kind: 'ROUNDS',
      shortcuts: [-10, -25],
      deals: true,
    });
  });

  it('donde no aporta nada no se ofrece', () => {
    expect(tableTool(game('Conecta 4', 'VERSUS'))).toBeNull();
    expect(tableTool(game('Virus!', 'WINNER'))).toBeNull();
    expect(tableTool(game('Warhammer 40.000', 'VERSUS', { target: 2 }))).toBeNull();
  });

  it('reparte los sitios alrededor del móvil', () => {
    expect(seating(2, true)).toEqual([[180], [0]]);
    expect(seating(5, true)).toEqual([[90, -90], [90, -90], [0]]);
    expect(seating(5, false).map((row) => row.length)).toEqual([3, 2]);
  });

  it('se abre desde el tapete', async () => {
    render(<MatchSheet match={magic()} names={names} actions={actions()} />);
    tap('Pantalla completa');
    expect(await screen.findByRole('dialog', { name: 'Magic: The Gathering' })).toBeInTheDocument();
  });
});

describe('contador de vidas', () => {
  it('en un duelo, quedarse a cero pregunta antes de apuntar la partida', async () => {
    const { sheet } = open(magic());
    tap('Bea: quitar 1', 20);
    expect(screen.queryByRole('dialog', { name: 'Gana Ana' })).not.toBeInTheDocument();
    quiet();
    expect(screen.getByRole('dialog', { name: 'Gana Ana' })).toBeInTheDocument();
    expect(sheet.add).not.toHaveBeenCalled();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([
      { sideId: 701, won: true },
      { sideId: 702, won: false },
    ]);
  });

  it('«Seguir» no vuelve a preguntar hasta que cambie algo, y deshacer devuelve la vida', () => {
    open(magic());
    tap('Bea: quitar 1', 20);
    quiet();
    tap('Seguir');
    expect(screen.queryByRole('dialog', { name: 'Gana Ana' })).not.toBeInTheDocument();
    tap('Deshacer', 2);
    expect(seat('Bea')).toHaveTextContent('1');
    tap('Bea: quitar 1');
    quiet();
    expect(screen.getByRole('dialog', { name: 'Gana Ana' })).toBeInTheDocument();
  });

  it('lo que va en la mesa sobrevive a cerrarla', () => {
    const shown = magic();
    const first = open(shown);
    tap('Bea: quitar 1', 3);
    first.show({ ...shown, id: 777 });
    expect(seat('Bea')).toHaveTextContent('20');
    first.show(shown);
    expect(seat('Bea')).toHaveTextContent('17');
  });

  it('recién apuntada una partida, deshacer la recupera', () => {
    const shown = magic();
    const { sheet } = open({ ...shown, entries: match('VERSUS').entries });
    tap('Deshacer');
    expect(sheet.remove).toHaveBeenCalledWith(901);
  });

  it('dejar pulsado cuenta de cinco en cinco sin sumar otro al soltar', () => {
    open(magic());
    const less = screen.getByRole('button', { name: 'Ana: quitar 1' });
    fireEvent.pointerDown(less);
    act(() => vi.advanceTimersByTime(950));
    fireEvent.pointerUp(less);
    fireEvent.click(less);
    quiet();
    tap('Ana: sumar 1');
    expect(seat('Ana')).toHaveTextContent('11');
  });

  it('el daño de comandante baja la vida y con 21 del mismo se cae', async () => {
    const { sheet } = open(commander());
    tap('Más de Ana');
    tap('Daño del comandante de Bea: sumar 1', 20);
    tap('Listo');
    quiet();
    expect(seat('Ana')).toHaveTextContent('20');
    expect(screen.queryByRole('button', { name: 'Fuera' })).not.toBeInTheDocument();
    tap('Más de Ana');
    tap('Daño del comandante de Bea: sumar 1');
    tap('Listo');
    quiet();
    expect(screen.getByRole('dialog', { name: 'Ana: 21 de comandante' })).toBeInTheDocument();
    tap('Fuera');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([0, 1, 1]);
  });

  it('drenar quita 1 a cada rival y da 1, sean cuantos sean', () => {
    open(commander());
    tap('Más de Ana');
    tap('Rivales −1, yo +1');
    tap('Listo');
    expect(seat('Ana')).toHaveTextContent('41');
    expect(seat('Bea')).toHaveTextContent('39');
    expect(seat('Carlos')).toHaveTextContent('39');
  });

  it('quien gana de golpe deja a los demás empatados', async () => {
    const { sheet } = open(commander());
    tap('Opciones');
    tap(/Alguien gana ya/);
    tap('Carlos');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([0, 0, 1]);
  });
});

describe('lo que pidieron en la tienda', () => {
  it('si caen los dos no gana quien está a cero: se pregunta', async () => {
    const { sheet } = open(game('Flesh and Blood', 'VERSUS'));
    tap('Ana: quitar 1', 40);
    quiet();
    tap('Seguir');
    tap('Bea: quitar 1', 40);
    quiet();
    expect(screen.getByRole('dialog', { name: 'Caéis los dos' })).toBeInTheDocument();
    tap('Empate');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.won)).toEqual([false, false]);
  });

  it('dos que caen a la vez comparten puesto', async () => {
    const { sheet } = open(commander());
    tap('Ana: quitar 1', 40);
    tap('Bea: quitar 1', 40);
    quiet();
    expect(screen.getByRole('dialog', { name: 'Caen Ana y Bea' })).toBeInTheDocument();
    tap('Fuera');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([0, 0, 1]);
  });

  it('rendirse se confirma', async () => {
    const { sheet } = open(magic());
    tap('Más de Ana');
    tap('Me rindo');
    expect(sheet.add).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Gana Bea' })).toBeInTheDocument();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([{ won: false }, { won: true }]);
  });

  it('la flecha devuelve a la mesa a quien acaba de caer', async () => {
    const shown = commander();
    const { sheet, show } = open(shown);
    tap('Más de Ana');
    tap('Estoy fuera');
    tap('Fuera');
    await act(async () => {});
    const [entry] = match('ROUND_POINTS').entries;
    show({ ...shown, entries: [entry] });
    tap('Deshacer');
    expect(sheet.remove).toHaveBeenCalledWith(entry.id);
  });

  it('la siguiente la empieza quien ha perdido', () => {
    const shown = magic();
    const { show } = open(shown);
    show({ ...shown, entries: match('VERSUS').entries });
    expect(seat('Bea')).toHaveTextContent('Empieza');
  });

  it('cada uno empieza con la vida de su base, y se recuerda en la siguiente', () => {
    const shown = game('Star Wars: Unlimited', 'VERSUS', { target: 2 });
    const { show } = open(shown);
    tap('Más de Ana');
    tap('25');
    tap('Listo');
    expect(seat('Ana')).toHaveTextContent('25');
    expect(seat('Bea')).toHaveTextContent('30');
    show({ ...shown, entries: match('VERSUS').entries });
    expect(seat('Ana')).toHaveTextContent('25');
  });

  it('un golpe de cualquier cantidad se escribe', () => {
    open(game('Yu-Gi-Oh!', 'VERSUS'));
    tap('Más de Ana');
    tap('Otra cantidad');
    ['2', '8', '5', '0'].forEach((key) => tap(key));
    tap('Quitar');
    tap('Listo');
    expect(seat('Ana')).toHaveTextContent('5150');
  });
});

describe('tanteo', () => {
  it('al llegar a 40 se apunta el juego entero de una vez', async () => {
    const { sheet } = open(mus());
    tap('Bea: sumar 3');
    tap('Ana: sumar 5', 8);
    expect(screen.getByRole('dialog', { name: 'Juego para Ana' })).toBeInTheDocument();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([{ points: 40 }, { points: 3 }]);
  });

  it('un órdago cierra el juego', async () => {
    const { sheet } = open(mus());
    tap('Órdago');
    tap('Bea');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([
      { won: false, extras: null },
      { won: true, extras: { ordagos: 1 } },
    ]);
  });

  it('un toque de más al cerrar se deshace desde el aviso', () => {
    open(mus());
    tap('Ana: sumar 5', 8);
    tap('Quitar lo último');
    expect(screen.queryByRole('dialog', { name: 'Juego para Ana' })).not.toBeInTheDocument();
    expect(seat('Ana')).toHaveTextContent('35');
  });

  it('la mano sigue de un juego al siguiente', async () => {
    const shown = mus();
    const { show } = open(shown);
    tap(/Ana es mano/);
    tap(/Bea es mano/);
    tap('Ana: sumar 5', 8);
    tap('Apuntar');
    await act(async () => {});
    show({ ...shown, entries: match('SETS').entries });
    expect(screen.getByRole('button', { name: /Bea es mano/ })).toBeInTheDocument();
  });

  it('al guiñote, si los dos pasan de 101 se pregunta quién gana', async () => {
    const { sheet } = open(game('Guiñote', 'SETS', { setPoints: 101, target: 3 }));
    tap('Ana: sumar 40', 3);
    tap('Seguir sumando');
    tap('Bea: sumar 40', 3);
    tap('Cerrar juego');
    tap('Bea');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([
      { points: 120, won: false },
      { points: 120, won: true },
    ]);
  });

  it('el set de pádel no se cierra 6-5, pero sí 7-6', () => {
    open(game('Pádel', 'SETS', { setPoints: 6, target: 2 }));
    tap('Bea: sumar 1', 5);
    tap('Ana: sumar 1', 6);
    expect(screen.queryByRole('dialog', { name: /Set para/ })).not.toBeInTheDocument();
    tap('Bea: sumar 1');
    tap('Ana: sumar 1');
    expect(screen.getByRole('dialog', { name: 'Set para Ana' })).toBeInTheDocument();
  });

  it('dice quién saca: dos cada uno', () => {
    open(game('Ping-pong', 'SETS', { setPoints: 11, target: 3 }));
    expect(screen.getByRole('button', { name: /Saca Ana/ })).toBeInTheDocument();
    tap('Ana: sumar 1', 2);
    expect(screen.getByRole('button', { name: /Saca Bea/ })).toBeInTheDocument();
  });

  it('al ping-pong hay que ganar de dos', () => {
    open(game('Ping-pong', 'SETS', { setPoints: 11, target: 3 }));
    tap('Bea: sumar 1', 10);
    tap('Ana: sumar 1', 11);
    expect(screen.queryByRole('dialog', { name: /Juego para/ })).not.toBeInTheDocument();
    tap('Ana: sumar 1');
    expect(screen.getByRole('dialog', { name: 'Juego para Ana' })).toBeInTheDocument();
  });
});

describe('libreta', () => {
  it('se escribe con su teclado, de uno en uno, y la ronda va de una vez', async () => {
    const { sheet } = open(game('Chinchón', 'ROUND_POINTS', { target: 100 }));
    tap('2');
    tap('5');
    tap('Siguiente');
    tap('−10');
    tap('Apuntar ronda');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([25, -10]);
  });

  it('tras el −10, otra cifra empieza de nuevo', async () => {
    const { sheet } = open(game('Chinchón', 'ROUND_POINTS', { target: 100 }));
    tap('−10');
    tap('5');
    tap('Apuntar ronda');
    expect(sheet.add).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Sin puntos: Bea' })).toBeInTheDocument();
    tap('Cuentan 0');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([5, 0]);
  });

  it('solo reparte quien sigue en pie, y solo donde se reparte', () => {
    const shown = game('Chinchón', 'ROUND_POINTS', { target: 100 });
    const [ana, bea] = shown.state.sides;
    const { show } = open(shown);
    show({ ...shown, state: { ...shown.state, sides: [{ ...ana, eliminated: true }, bea] } });
    expect(screen.getByRole('button', { name: /Reparte Bea/ })).toBeInTheDocument();
    show(game('Tabú', 'ROUND_POINTS'));
    expect(screen.queryByText(/Reparte/)).not.toBeInTheDocument();
  });

  it('una ronda de antes se corrige, y sin meta se termina desde la libreta', async () => {
    const shown = game('Tabú', 'ROUND_POINTS');
    const { entries } = match('ROUND_POINTS');
    const { sheet } = open({ ...shown, entries });
    tap('Rondas anteriores');
    tap('Corregir la ronda 1');
    tap('Borrar');
    tap('8');
    tap('Guardar');
    await waitFor(() => expect(sheet.edit).toHaveBeenCalled());
    expect(vi.mocked(sheet.edit).mock.calls[0][1].map((value) => value.points)).toEqual([8, 5]);
    tap('Rondas anteriores');
    tap('Terminar partida');
    expect(sheet.finish).toHaveBeenCalled();
  });

  it('a los dardos se ve lo que queda, si se pasa y quién cierra', () => {
    const shown = game('Dardos 301', 'ROUND_POINTS', {
      mode: 'COUNTDOWN',
      start: 301,
      target: 301,
    });
    open(shown);
    ['3', '0'].forEach((key) => tap(key));
    expect(screen.getByRole('button', { name: /Ana/ })).toHaveTextContent('Le quedan 271');
    tap('2');
    expect(screen.getByRole('button', { name: /Ana/ })).toHaveTextContent('Se pasa');
    tap('Borrar');
    tap('1');
    expect(screen.getByRole('button', { name: 'Cierra Ana' })).toBeEnabled();
  });

  it('con una ronda de camino no se apunta otra', () => {
    open(game('Chinchón', 'ROUND_POINTS', { target: 100 }), actions({ adding: 1 }));
    tap('2');
    expect(screen.getByRole('button', { name: 'Apuntar ronda' })).toBeDisabled();
  });
});

it('acabada la partida, se termina desde la mesa y se olvida lo suyo', () => {
  const shown = magic();
  const { sheet, show } = open(shown);
  tap('Bea: quitar 1');
  show({ ...shown, state: { ...shown.state, finished: true, leaderSideIds: [701] } });
  tap('Terminar partida');
  expect(sheet.finish).toHaveBeenCalled();
});

describe('lo que faltaba', () => {
  const pocha = (seats = 3) => game('Pocha', 'ROUND_POINTS', { mode: 'BIDS' }, seats);

  it('pocha: piden en orden, quien reparte no puede cuadrar, y los puntos salen solos', async () => {
    const { sheet } = open(pocha());
    tap('Una carta más');
    // Reparte Ana: empieza Bea.
    expect(screen.getByRole('status')).toHaveTextContent('Pide Bea');
    tap('1');
    tap('0');
    expect(screen.getByRole('status')).toHaveTextContent('Pide Ana');
    expect(screen.getByRole('button', { name: '1' })).toBeDisabled();
    tap('0');
    expect(screen.getByRole('status')).toHaveTextContent('Faltan 1');
    tap('Ya hemos jugado');
    ['1', '1', '0'].forEach((made) => tap(made));
    expect(screen.getByRole('status')).toHaveTextContent('Todo cuadra');
    tap('Apuntar ronda');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([
      { points: 10, extras: { bid: 0, made: 0 } },
      { points: 15, extras: { bid: 1, made: 1 } },
      { points: -5, extras: { bid: 0, made: 1 } },
    ]);
  });

  it('un empate al final se desempata ahí mismo', () => {
    const shown = game('Escoba', 'ROUND_POINTS', { target: 21 });
    const { sheet } = open({
      ...shown,
      state: { ...shown.state, finished: true, leaderSideIds: [701, 702] },
    });
    tap('Desempata Bea');
    expect(sheet.settle).toHaveBeenCalledWith(702);
  });

  it('el chinchón gana la partida, y quien se pasa puede reengancharse', async () => {
    const shown = game('Chinchón', 'ROUND_POINTS', { target: 100, atTarget: 'OUT' }, 3);
    const totals = [110, 40, 62];
    const { sheet } = open({
      ...shown,
      entries: match('ROUND_POINTS').entries,
      state: {
        ...shown.state,
        sides: shown.state.sides.map((side, index) => ({
          ...side,
          total: totals[index],
          eliminated: index === 0,
        })),
      },
    });
    tap(/^A?.*Ana.*Fuera/);
    tap('Vuelve con 62');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([-48, 0, 0]);
    tap('Chinchón');
    tap('Carlos');
    expect(sheet.settle).toHaveBeenCalledWith(703);
  });

  it('al Rummikub, quien cierra suma lo que queda a los demás', async () => {
    const { sheet } = open(game('Rummikub', 'ROUND_POINTS', {}, 3));
    ['1', '2'].forEach((key) => tap(key));
    tap('Siguiente');
    tap('Siguiente');
    tap('8');
    tap('Apuntar ronda');
    expect(screen.getByRole('dialog', { name: 'Bea cierra y suma 20' })).toBeInTheDocument();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([-12, 20, -8]);
  });

  it('Tabú: el turno tiene su tiempo y sus aciertos van a la ronda', () => {
    open(game('Tabú', 'ROUND_POINTS'));
    tap(/Turno de Ana/);
    tap('Empezar');
    tap('+1', 4);
    tap('−1');
    act(() => vi.advanceTimersByTime(61_000));
    expect(screen.getByRole('timer')).toHaveTextContent('¡Tiempo!');
    tap('Listo');
    expect(screen.getByRole('button', { name: /^A?.*Ana/ })).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: /Turno de Bea/ })).toBeInTheDocument();
  });

  it('reloj de ajedrez: corre el del otro, y al agotarse se pregunta', async () => {
    const { sheet } = open(game('Ajedrez', 'VERSUS'));
    fireEvent.click(screen.getByRole('button', { name: /^Bea: 10:00/ }));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole('button', { name: /^Ana: 9:5[45]/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Ana/ }));
    act(() => vi.advanceTimersByTime(601_000));
    expect(screen.getByRole('dialog', { name: 'Se acabó el tiempo' })).toBeInTheDocument();
    tap('Gana Ana');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)).toMatchObject([{ won: true }, { won: false }]);
  });

  it('Warhammer cuenta puntos, sin que nadie caiga, y guarda el marcador', async () => {
    const { sheet } = open(game('Warhammer 40.000', 'VERSUS'));
    tap('Ana: sumar 1', 3);
    tap('Bea: sumar 1', 2);
    quiet();
    tap('Opciones');
    tap(/Terminar/);
    expect(screen.getByRole('dialog', { name: 'Gana Ana, 3-2' })).toBeInTheDocument();
    tap('Apuntar');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet).map((value) => value.points)).toEqual([3, 2]);
  });
});

describe('desempate y datos por persona en la hoja', () => {
  it('un empate a puntos se desempata tocando a quien gana', async () => {
    const sheet = actions();
    const base = finished(match('FINAL'));
    render(
      <MatchSheet
        match={{ ...base, state: { ...base.state, leaderSideIds: [701, 702] } }}
        names={names}
        actions={sheet}
      />,
    );
    tap('Desempatar');
    expect(screen.queryByRole('button', { name: 'Carlos' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bea$/ }));
    await waitFor(() => expect(sheet.settle).toHaveBeenCalledWith(702));
  });

  it('en un cooperativo cada uno tiene su papel', () => {
    const sheet = actions();
    const base = match(
      'COOP',
      { fields: [{ key: 'rol', label: 'Rol', scope: 'PLAYER', type: 'TEXT' }] },
      { entries: [] },
    );
    const group = { ...base.sides[0], playerIds: [11, 12], playerNames: ['Ana', 'Bea'] };
    render(<MatchSheet match={{ ...base, sides: [group] }} names={names} actions={sheet} />);
    fireEvent.change(screen.getByLabelText('Rol de Bea'), { target: { value: 'Médico' } });
    expect(sheet.draftFields).toHaveBeenLastCalledWith({}, { 701: { 'rol#12': 'Médico' } });
  });

  it('por apartados o solo el total', async () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={match(
          'FINAL',
          {
            mode: 'CATEGORIES',
            fields: [{ key: 'aves', label: 'Aves', scope: 'ROUND', type: 'NUMBER' }],
          },
          { entries: [] },
        )}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.getByLabelText('Aves de Ana')).toBeInTheDocument();
    tap('Solo el total');
    ['Ana', 'Bea', 'Carlos'].forEach((name, index) =>
      fireEvent.change(screen.getByLabelText(`Puntos de ${name}`), {
        target: { value: String(80 + index) },
      }),
    );
    tap('Guardar resultado');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(saved(sheet)[2]).toMatchObject({ points: 82, extras: null });
  });
});
