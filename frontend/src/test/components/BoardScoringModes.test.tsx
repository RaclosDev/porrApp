import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, getSelectMenu } from '../selectMenu';
import { describe, expect, it, vi } from 'vitest';
import GameEditor from '../../components/board/GameEditor';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import {
  bidPoints,
  formOf,
  formatTime,
  leaguePointsSummary,
  pointSystemHint,
  pointSystemOf,
  rulesSummary,
  shownTotal,
} from '../../components/board/boardFormat';
import type { BoardField, BoardMatch, BoardRules } from '../../services/endpoints/board';
import { sideName } from '../../components/board/boardFormat';
import { finished, match, names } from '../boardFixtures';
import { installDoubleTapGuard } from '../../utils/ignoreDoubleTap';

function actions(overrides: Partial<SheetActions> = {}): SheetActions {
  return {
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
  };
}

/** Una partida recién empezada, sin apuntes y con todos en pie. */
function fresh(
  sheet: BoardMatch['sheet'],
  rules: BoardRules,
  overrides: Partial<BoardMatch> = {},
): BoardMatch {
  const base = match(sheet, rules, { entries: [] });
  return {
    ...base,
    state: {
      ...base.state,
      sides: base.state.sides.map((side) => ({ ...side, total: 0, eliminated: false })),
    },
    ...overrides,
  };
}

const sentValues = (sheet: SheetActions) => vi.mocked(sheet.add).mock.calls[0][0];
const round = (key: string, label: string): BoardField => ({
  key,
  label,
  scope: 'ROUND',
  type: 'NUMBER',
  options: null,
});

describe('maneras nuevas de apuntar una partida', () => {
  it('orden de caída: un toque en quien cae y los demás siguen en pie', async () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={fresh('ROUND_POINTS', { mode: 'ELIMINATION' })}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.getByText('¿Quién cae?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ana' })).toHaveTextContent('En pie');
    fireEvent.click(screen.getByRole('button', { name: 'Bea' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet).map((value) => value.points)).toEqual([1, 0, 1]);
  });

  it('orden de caída: el segundo toque de uno doble no tira a otro', async () => {
    installDoubleTapGuard();
    const sheet = actions();
    render(
      <MatchSheet
        match={fresh('ROUND_POINTS', { mode: 'ELIMINATION' })}
        names={names}
        actions={sheet}
      />,
    );
    const tap = (name: string) => {
      const button = screen.getByRole('button', { name });
      fireEvent.pointerDown(button);
      fireEvent.click(button, { detail: 1 });
    };
    tap('Bea');
    // Bea se va y Ana ocupa su hueco, bajo el dedo.
    const next = screen.getByRole('button', { name: 'Ana' });
    document.elementFromPoint = () => next;
    tap('Ana');
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sheet.add).toHaveBeenCalledTimes(1);
  });

  it('orden de caída: lista de caídas, quien ya cayó sigue en su sitio, apagado, y se deshace la última', () => {
    const sheet = actions();
    // En la partida de ejemplo Carlos ya está fuera y la primera caída fue la de Ana (0 puntos).
    render(
      <MatchSheet
        match={match('ROUND_POINTS', { mode: 'ELIMINATION' })}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.getByText('1.ª caída')).toBeInTheDocument();
    expect(screen.getByText('3.º puesto')).toBeInTheDocument();
    const input = screen.getByRole('region', { name: 'Apuntar' });
    expect(within(input).getByRole('button', { name: 'Carlos' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer la última caída' }));
    expect(sheet.remove).toHaveBeenCalledWith(901);
  });

  it('cuenta atrás: el marcador enseña lo que queda y se apunta lo que resta cada uno', async () => {
    const sheet = actions();
    const base = match('ROUND_POINTS', { mode: 'COUNTDOWN', start: 301, target: 301 });
    render(<MatchSheet match={base} names={names} actions={sheet} />);
    expect(screen.getByLabelText('Bea: 5')).toHaveTextContent('296');
    expect(screen.getByText('Ronda 2: puntos que hace cada uno')).toBeInTheDocument();
    expect(screen.getByText('Desde').nextElementSibling).toHaveTextContent('301');
    // De una cuenta atrás solo se resta: no hay signo que cambiar.
    expect(
      screen.queryByRole('button', { name: 'Cambiar el signo de Ana' }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Puntos de Ana'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet)[0].points).toBe(60);
  });

  it('bazas pedidas: los puntos salen de lo que se pide y lo que se hace', async () => {
    const sheet = actions();
    const rules: BoardRules = {
      mode: 'BIDS',
      fields: [round('bid', 'Pide'), round('made', 'Hace')],
    };
    render(<MatchSheet match={fresh('ROUND_POINTS', rules)} names={names} actions={sheet} />);
    const save = screen.getByRole('button', { name: 'Apuntar ronda' });
    expect(save).toBeDisabled();
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Bazas que pide Ana', '2');
    type('Bazas que hace Ana', '2');
    type('Bazas que pide Bea', '3');
    type('Bazas que hace Bea', '1');
    type('Bazas que pide Carlos', '0');
    type('Bazas que hace Carlos', '0');
    expect(screen.getByText('+20')).toBeInTheDocument();
    expect(screen.getByText('-10')).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet)).toEqual([
      { sideId: 701, points: 20, won: false, extras: { bid: 2, made: 2 } },
      { sideId: 702, points: -10, won: false, extras: { bid: 3, made: 1 } },
      { sideId: 703, points: 10, won: false, extras: { bid: 0, made: 0 } },
    ]);
  });

  it('bazas pedidas: «-3» no se convierte en 3', () => {
    render(
      <MatchSheet
        match={match('ROUND_POINTS', { mode: 'BIDS' })}
        names={names}
        actions={actions()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Bazas que pide Ana'), { target: { value: '-3' } });
    expect(screen.getByRole('alert')).toHaveTextContent('«-3» no vale');
  });

  it('bazas pedidas: cada ronda apuntada dice lo pedido, lo hecho y los puntos', () => {
    const rules: BoardRules = {
      mode: 'BIDS',
      fields: [round('bid', 'Pide'), round('made', 'Hace')],
    };
    const base = match('ROUND_POINTS', rules);
    base.entries[0].values = [
      { sideId: 701, points: 20, won: false, extras: { bid: 2, made: 2 } },
      { sideId: 702, points: -5, won: false, extras: { bid: 1 } },
      { sideId: 703, points: 10, won: false, extras: null },
    ];
    render(<MatchSheet match={base} names={names} />);
    const row = within(screen.getByRole('table')).getAllByRole('row')[1];
    expect(row).toHaveTextContent('2/2 +20');
    expect(row).toHaveTextContent('1/0 -5');
  });

  it('al corregir, los ceros que no se guardaron salen como 0; «1,5» se avisa y no se guarda', () => {
    const rules: BoardRules = {
      mode: 'BIDS',
      fields: [round('bid', 'Pide'), round('made', 'Hace')],
    };
    const base = match('ROUND_POINTS', rules);
    base.entries[0].values = [
      { sideId: 701, points: 20, won: false, extras: { bid: 2, made: 2 } },
      { sideId: 702, points: -5, won: false, extras: { bid: 1 } },
      { sideId: 703, points: 10, won: false, extras: null },
    ];
    render(<MatchSheet match={base} names={names} actions={actions()} />);
    fireEvent.click(screen.getByRole('button', { name: '1: corregir' }));
    const editor = within(screen.getByRole('group', { name: 'Corregir el apunte' }));
    expect(editor.getByLabelText('Bazas que hace Bea')).toHaveValue('0');
    expect(editor.getByLabelText('Bazas que pide Carlos')).toHaveValue('0');
    const save = editor.getByRole('button', { name: 'Guardar corrección' });
    expect(save).toBeEnabled();
    fireEvent.change(editor.getByLabelText('Bazas que pide Carlos'), { target: { value: '1,5' } });
    expect(editor.getByLabelText('Bazas que pide Carlos')).toHaveValue('1,5');
    expect(editor.getByRole('alert')).toHaveTextContent('«1,5» no vale');
    expect(save).toBeDisabled();
  });

  it('cooperativo reabierto: sale marcado cómo acabó', () => {
    const base = match('COOP');
    render(<MatchSheet match={base} names={names} actions={actions()} />);
    expect(screen.getByRole('button', { name: 'Hemos ganado' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('por categorías: suma los apartados de cada uno y guarda el desglose', async () => {
    const sheet = actions();
    const rules: BoardRules = {
      mode: 'CATEGORIES',
      fields: [round('militar', 'Militar'), round('ciencia', 'Ciencia')],
    };
    render(<MatchSheet match={fresh('FINAL', rules)} names={names} actions={sheet} />);
    fireEvent.change(screen.getByLabelText('Militar de Ana'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Ciencia de Ana'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Militar de Bea'), { target: { value: '-2' } });
    fireEvent.change(screen.getByLabelText('Ciencia de Carlos'), { target: { value: '0' } });
    const totals = within(screen.getByRole('table')).getAllByRole('row').at(-1)!;
    expect(totals).toHaveTextContent('Total19-20');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar resultado' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet)[0]).toEqual({
      sideId: 701,
      points: 19,
      won: false,
      extras: { militar: 12, ciencia: 7 },
    });
    expect(sentValues(sheet)[1].points).toBe(-2);
  });

  it('por categorías terminada: enseña el desglose de cada apartado', () => {
    const rules: BoardRules = {
      mode: 'CATEGORIES',
      fields: [round('militar', 'Militar'), round('ciencia', 'Ciencia')],
    };
    const base = match('FINAL', rules);
    base.entries[0].values = [
      { sideId: 701, points: 19, won: false, extras: { militar: 12, ciencia: 7 } },
      { sideId: 702, points: 5, won: false, extras: { ciencia: 5 } },
      { sideId: 703, points: 0, won: false, extras: null },
    ];
    render(<MatchSheet match={finished(base)} names={names} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Militar1200');
    expect(rows[2]).toHaveTextContent('Ciencia750');
    expect(rows[3]).toHaveTextContent('Total1950');
  });

  it('fichas: no deja guardar hasta que cuadra a cero', async () => {
    const sheet = actions();
    render(<MatchSheet match={fresh('FINAL', { mode: 'CHIPS' })} names={names} actions={sheet} />);
    const save = screen.getByRole('button', { name: 'Guardar resultado' });
    expect(screen.getByText('Lo que gana o pierde cada uno')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Puntos de Ana'), { target: { value: '30' } });
    expect(screen.getByRole('status')).toHaveTextContent('Sobran 30');
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Puntos de Bea'), { target: { value: '-50' } });
    expect(screen.getByRole('status')).toHaveTextContent('Faltan 20');
    fireEvent.change(screen.getByLabelText('Puntos de Carlos'), { target: { value: '20' } });
    expect(screen.getByRole('status')).toHaveTextContent('Cuadra');
    fireEvent.click(save);
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet).map((value) => value.points)).toEqual([30, -50, 20]);
  });

  it('fichas con los puntos del juego: perder resta y se ve con su signo', () => {
    const base = finished(match('FINAL', { mode: 'CHIPS', leagueSystem: 'GAME' }));
    const [first, second] = base.sides;
    render(
      <MatchSheet
        match={{
          ...base,
          sides: [
            { ...first, placement: 1, leaguePoints: 30 },
            { ...second, placement: 2, leaguePoints: -30 },
          ],
        }}
        names={names}
      />,
    );
    const result = screen.getByRole('region', { name: 'Resultado' });
    expect(result).toHaveTextContent('+30 puntos');
    expect(within(result).getAllByRole('listitem')[1]).toHaveTextContent('-30');
    expect(result).not.toHaveTextContent('+-30');
  });

  it('tiempo: minutos y segundos de cada uno, guardados en segundos', async () => {
    const sheet = actions();
    render(<MatchSheet match={fresh('FINAL', { mode: 'TIME' })} names={names} actions={sheet} />);
    const save = screen.getByRole('button', { name: 'Guardar resultado' });
    fireEvent.change(screen.getByLabelText('Minutos de Ana'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Segundos de Ana'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Segundos de Bea'), { target: { value: '59' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Minutos de Carlos'), { target: { value: '0' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Minutos de Carlos'), { target: { value: '61' } });
    fireEvent.click(save);
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(sentValues(sheet).map((value) => value.points)).toEqual([125, 59, 3660]);
  });

  it('tiempo: «1,5» o «1:30» no se convierten en otro número, se avisa', () => {
    render(
      <MatchSheet match={fresh('FINAL', { mode: 'TIME' })} names={names} actions={actions()} />,
    );
    for (const name of ['Bea', 'Carlos']) {
      fireEvent.change(screen.getByLabelText(`Minutos de ${name}`), { target: { value: '2' } });
    }
    const ana = screen.getByLabelText('Minutos de Ana');
    for (const text of ['1,5', '1:30', '-5']) {
      fireEvent.change(ana, { target: { value: text } });
      expect(ana).toHaveValue(text);
      expect(screen.getByRole('alert')).toHaveTextContent(`«${text}» no vale`);
      expect(screen.getByRole('button', { name: 'Guardar resultado' })).toBeDisabled();
    }
    fireEvent.change(ana, { target: { value: '1' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar resultado' })).toBeEnabled();
  });

  it('tiempo terminado: la lista enseña el tiempo de cada uno', () => {
    const base = match('FINAL', { mode: 'TIME', direction: 'LOW' });
    base.entries[0].values = [
      { sideId: 701, points: 125, won: false, extras: null },
      { sideId: 702, points: 3660, won: false, extras: null },
      { sideId: 703, points: 59, won: false, extras: null },
    ];
    base.state.sides[0].total = 125;
    base.state.sides[1].total = 3660;
    render(<MatchSheet match={finished(base)} names={names} />);
    const list = screen.getByRole('list', { name: 'Cómo ha quedado la partida' });
    expect(list).toHaveTextContent('2:05');
    expect(list).toHaveTextContent('1:01:00');
  });

  it('puntos de liga a mano: se reparten al terminar', () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={match('ROUND_POINTS', { leagueSystem: 'MANUAL' })}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Terminar partida' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Puntos de liga de Ana'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Puntos de liga de Carlos'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Repartir y terminar' }));
    expect(sheet.finish).toHaveBeenCalledWith({ 701: 4, 702: 0, 703: 1 });
  });

  it('a mano y de un solo apunte: con el resultado puesto solo queda repartir', () => {
    render(
      <MatchSheet
        match={match('FINAL', { leagueSystem: 'MANUAL' })}
        names={names}
        actions={actions()}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Apuntar' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Puntos de liga' })).toBeInTheDocument();
  });
});

describe('editor de un juego', () => {
  const open = (initial: { sheet: BoardMatch['sheet']; rules: BoardRules }) => {
    const onSubmit = vi.fn();
    render(
      <GameEditor
        initial={{ name: 'Juego', ...initial }}
        submitLabel="Guardar"
        busy={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );
    return onSubmit;
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  it('ofrece las trece maneras de apuntar', () => {
    open({ sheet: 'WINNER', rules: {} });
    expect(screen.getAllByRole('radio')).toHaveLength(13);
    expect(screen.getByRole('radio', { name: /Ganador/ })).toBeChecked();
  });

  it('cuenta atrás: pide con cuánto se empieza y qué pasa al llegar a cero', () => {
    const onSubmit = open({ sheet: 'ROUND_POINTS', rules: { target: 100 } });
    fireEvent.click(screen.getByRole('radio', { name: /Cuenta atrás/ }));
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Cada uno empieza con'), { target: { value: '20' } });
    chooseOption(getSelectMenu('Quien llega a cero'), 'OUT');
    save();
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      sheet: 'ROUND_POINTS',
      rules: { mode: 'COUNTDOWN', start: 20, target: 19, atTarget: 'OUT', direction: 'LOW' },
    });
  });

  it('cuenta atrás de dardos: quien llega a cero gana', () => {
    const onSubmit = open({ sheet: 'ROUND_POINTS', rules: { mode: 'COUNTDOWN', start: 301 } });
    save();
    expect(onSubmit.mock.calls[0][0].rules).toMatchObject({
      start: 301,
      target: 301,
      atTarget: 'WIN',
      direction: 'HIGH',
    });
  });

  it('bazas pedidas: pone sus dos contadores y explica cómo se puntúa', () => {
    const onSubmit = open({ sheet: 'ROUND_POINTS', rules: { fields: [round('orden', 'Orden')] } });
    fireEvent.click(screen.getByRole('radio', { name: /Bazas pedidas/ }));
    expect(screen.getByText(/Acertar las bazas pedidas da 10 puntos/)).toBeInTheDocument();
    save();
    const rules = onSubmit.mock.calls[0][0].rules as BoardRules;
    expect(rules.mode).toBe('BIDS');
    expect(rules.fields?.map((field) => field.key)).toEqual(['bid', 'made']);
  });

  it('por categorías: los apartados escritos pasan a ser los datos de la hoja', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: {} });
    fireEvent.click(screen.getByRole('radio', { name: /Por categorías/ }));
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Apartados (separados por comas)'), {
      target: { value: 'Militar, Ciencia, militar' },
    });
    save();
    const value = onSubmit.mock.calls[0][0];
    expect(value.sheet).toBe('FINAL');
    expect(value.rules.fields).toEqual([
      round('militar', 'Militar'),
      round('ciencia', 'Ciencia'),
      round('militar-2', 'militar'),
    ]);
  });

  it('más de doce apartados: dice cuántos sobran y no guarda hasta quitarlos', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: {} });
    fireEvent.click(screen.getByRole('radio', { name: /Por categorías/ }));
    const input = screen.getByLabelText('Apartados (separados por comas)');
    const list = (count: number) => Array.from({ length: count }, (_, i) => `A${i + 1}`).join(', ');
    fireEvent.change(input, { target: { value: list(14) } });
    expect(screen.getByRole('alert')).toHaveTextContent('Máximo 12 apartados: sobran 2');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(input, { target: { value: list(12) } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    save();
    expect(onSubmit.mock.calls[0][0].rules.fields).toHaveLength(12);
  });

  it('al editar un juego por categorías se ven sus apartados', () => {
    open({
      sheet: 'FINAL',
      rules: { mode: 'CATEGORIES', fields: [round('militar', 'Militar'), round('oro', 'Oro')] },
    });
    expect(screen.getByLabelText('Apartados (separados por comas)')).toHaveValue('Militar, Oro');
  });

  it('fichas, tiempo y orden de caída fijan quién gana', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: { direction: 'LOW' } });
    fireEvent.click(screen.getByRole('radio', { name: /Fichas/ }));
    expect(screen.queryByRole('button', { name: /^Gana: / })).not.toBeInTheDocument();
    save();
    fireEvent.click(screen.getByRole('radio', { name: /Tiempo/ }));
    save();
    fireEvent.click(screen.getByRole('radio', { name: /Orden de caída/ }));
    save();
    expect(onSubmit.mock.calls.map((call) => [call[0].sheet, call[0].rules.direction])).toEqual([
      ['FINAL', 'HIGH'],
      ['FINAL', 'LOW'],
      ['ROUND_POINTS', 'HIGH'],
    ]);
  });

  it('al salir de bazas o de categorías se van sus contadores, no los de la persona', () => {
    const onSubmit = open({
      sheet: 'ROUND_POINTS',
      rules: {
        mode: 'BIDS',
        fields: [
          round('bid', 'Pide'),
          round('made', 'Hace'),
          { key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' },
        ],
      },
    });
    fireEvent.click(screen.getByRole('radio', { name: /Resultado final/ }));
    save();
    const keys = () =>
      (onSubmit.mock.lastCall![0].rules as BoardRules).fields?.map((field) => field.key);
    expect(keys()).toEqual(['color']);
    // Uno puesto a mano sigue ahí después de pasar por categorías y volver.
    fireEvent.change(screen.getByLabelText('Nombre del dato'), { target: { value: 'Faltas' } });
    chooseOption(getSelectMenu('De'), 'ROUND');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    fireEvent.click(screen.getByRole('radio', { name: /Por categorías/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Resultado final/ }));
    save();
    expect(keys()).toEqual(['color', 'faltas']);
  });

  it('si gana quien menos, los puntos del juego no se ofrecen y los guardados así pasan a podio', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: { direction: 'LOW', leagueSystem: 'GAME' } });
    const system = getSelectMenu('Cómo se reparten');
    expect(system).toHaveAttribute('data-value', 'PODIUM');
    fireEvent.click(system);
    expect(screen.queryByRole('option', { name: 'Los puntos del juego' })).not.toBeInTheDocument();
    fireEvent.click(system);
    save();
    expect(onSubmit.mock.calls[0][0].rules.leagueSystem).toBeNull();
  });

  it('por juegos no se ofrece «quien menos», y lo elegido en otra hoja no se cuela', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: { direction: 'LOW' } });
    fireEvent.click(screen.getByRole('radio', { name: /Por juegos/ }));
    expect(screen.queryByRole('button', { name: /^Gana(:|$)/ })).not.toBeInTheDocument();
    save();
    expect(onSubmit.mock.calls[0][0].rules.direction).toBeNull();
  });

  it('un objetivo con decimales se queda escrito, avisa y no deja guardar', () => {
    const onSubmit = open({ sheet: 'ROUND_POINTS', rules: {} });
    const target = screen.getByLabelText('Objetivo de puntos');
    fireEvent.change(target, { target: { value: '1,5' } });
    expect(target).toHaveValue('1,5');
    expect(screen.getByRole('alert')).toHaveTextContent('Solo números enteros');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(target, { target: { value: '1.000' } });
    save();
    expect(onSubmit.mock.calls[0][0].rules.target).toBe(1000);
  });

  it('otra tabla: lo que no son puntos por puesto se avisa en la casilla y no se guarda', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: {} });
    chooseOption(getSelectMenu('Cómo se reparten'), 'CUSTOM');
    const table = screen.getByLabelText('Puntos por puesto');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    for (const value of ['', 'diez', '3.5, 1', '150, 100', '-1, 2']) {
      fireEvent.change(table, { target: { value } });
      expect(screen.getByRole('alert')).toHaveTextContent('Números enteros del 0 al 100');
      expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    }
    fireEvent.change(table, { target: { value: '4; 2; 1' } });
    save();
    expect(onSubmit.mock.calls[0][0].rules.leaguePoints).toEqual([4, 2, 1]);
  });

  it('el dato extra escrito se guarda sin pulsar «Añadir dato»; una lista pide sus opciones', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: {} });
    fireEvent.change(screen.getByLabelText('Nombre del dato'), { target: { value: 'Color' } });
    chooseOption(getSelectMenu('Tipo'), 'CHOICE');
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe al menos una opción');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Añadir dato' }));
    expect(screen.queryByRole('button', { name: 'Quitar Color' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Opciones (separadas por comas)'), {
      target: { value: 'Rojo, Azul' },
    });
    save();
    expect(onSubmit.mock.calls[0][0].rules.fields).toEqual([
      { key: 'color', label: 'Color', scope: 'PLAYER', type: 'CHOICE', options: ['Rojo', 'Azul'] },
    ]);
  });

  it('puntos de liga: se elige el sistema de una lista, con su peso y el punto por venir', () => {
    const onSubmit = open({ sheet: 'FINAL', rules: {} });
    const system = getSelectMenu('Cómo se reparten');
    expect(system).toHaveAttribute('data-value', 'PODIUM');
    chooseOption(system, 'LONG');
    expect(screen.getByText(/5, 3, 2 y 1 a los cuatro primeros/)).toBeInTheDocument();
    chooseOption(getSelectMenu('Peso del juego'), '2');
    fireEvent.click(screen.getByLabelText(/Punto por venir/));
    save();
    expect(onSubmit.mock.calls[0][0].rules).toMatchObject({
      leaguePoints: [5, 3, 2, 1],
      leagueSystem: null,
      weight: 2,
      attendancePoint: true,
    });

    chooseOption(getSelectMenu('Cómo se reparten'), 'SIZE');
    save();
    expect(onSubmit.mock.calls[1][0].rules).toMatchObject({
      leagueSystem: 'SIZE',
      leaguePoints: null,
    });

    chooseOption(getSelectMenu('Cómo se reparten'), 'CUSTOM');
    fireEvent.change(screen.getByLabelText('Puntos por puesto'), { target: { value: '4, 2 1' } });
    save();
    expect(onSubmit.mock.calls[2][0].rules.leaguePoints).toEqual([4, 2, 1]);

    chooseOption(getSelectMenu('Cómo se reparten'), 'MANUAL');
    expect(screen.queryByRole('button', { name: /^Peso del juego: / })).not.toBeInTheDocument();
    save();
    expect(onSubmit.mock.calls[3][0].rules).toMatchObject({
      leagueSystem: 'MANUAL',
      weight: null,
      attendancePoint: null,
    });
  });
});

describe('textos de las reglas y de los puntos', () => {
  it('resume cada manera de apuntar', () => {
    expect(rulesSummary('ROUND_POINTS', { mode: 'ELIMINATION' })).toBe(
      'Orden de caída · gana el último en pie',
    );
    expect(rulesSummary('ROUND_POINTS', { mode: 'COUNTDOWN', start: 20, atTarget: 'OUT' })).toBe(
      'Cuenta atrás · desde 20 · quien llega a cero queda fuera',
    );
    expect(rulesSummary('ROUND_POINTS', { mode: 'COUNTDOWN', start: 301 })).toContain(
      'gana quien llega justo a cero',
    );
    expect(rulesSummary('ROUND_POINTS', { mode: 'BIDS', rounds: 10 })).toBe(
      'Bazas pedidas · gana quien más · 10 rondas',
    );
    expect(rulesSummary('FINAL', { mode: 'CHIPS' })).toContain('cuadrar a cero');
    expect(rulesSummary('FINAL', { mode: 'TIME' })).toBe('Tiempo · gana el más rápido');
    expect(rulesSummary('FINAL', { mode: 'CATEGORIES', direction: 'LOW' })).toBe(
      'Por categorías · gana quien menos',
    );
    expect(formOf('FINAL', null).label).toBe('Resultado final');
  });

  it('dice cómo reparte los puntos de liga cada sistema', () => {
    expect(leaguePointsSummary({}, 'FINAL')).toBe('1.º 3 · 2.º 1');
    // Donde solo se apunta quién gana, nadie más suma.
    expect(leaguePointsSummary({}, 'WINNER')).toBe('1.º 3');
    expect(pointSystemHint('PODIUM', 'WINNER')).toBe('3 puntos a quien gana y nada al resto.');
    expect(pointSystemHint('PODIUM', 'FINAL')).toMatch(/1 al segundo/);
    expect(leaguePointsSummary({ leagueSystem: 'SIZE', weight: 2 }, 'FINAL')).toBe(
      '1 por cada rival superado · cuenta doble',
    );
    expect(
      leaguePointsSummary({ leagueSystem: 'GAME', weight: 3, attendancePoint: true }, 'FINAL'),
    ).toBe('los de la propia partida · cuenta triple · +1 por jugar');
    expect(leaguePointsSummary({ leaguePoints: [1], weight: 4 }, 'FINAL')).toBe(
      '1.º 1 · cuenta por 4',
    );
    expect(leaguePointsSummary({ leagueSystem: 'MANUAL' }, 'FINAL')).toBe(
      'se reparten a mano al terminar',
    );
    expect(leaguePointsSummary({ leagueSystem: 'GAME', direction: 'LOW' }, 'FINAL')).toBe(
      '1.º 3 · 2.º 1',
    );
    expect(pointSystemOf({ leaguePoints: [3, 1] })).toBe('PODIUM');
    expect(pointSystemOf({ leaguePoints: [1] })).toBe('ONE');
    expect(pointSystemOf({ leaguePoints: [5, 3, 2, 1] })).toBe('LONG');
    expect(pointSystemOf({ leaguePoints: [4, 2] })).toBe('CUSTOM');
    expect(pointSystemOf({ leagueSystem: 'GAME' })).toBe('GAME');
    expect(pointSystemOf({ leagueSystem: 'MANUAL' })).toBe('MANUAL');
  });

  it('tiempos, bazas y lo que queda en una cuenta atrás', () => {
    expect(formatTime(59)).toBe('0:59');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(bidPoints(0, 0)).toBe(10);
    expect(bidPoints(3, 3)).toBe(25);
    expect(bidPoints(1, 4)).toBe(-15);
    expect(shownTotal({ mode: 'COUNTDOWN', start: 301 }, 61)).toBe('240');
    expect(shownTotal({ mode: 'TIME' }, 125)).toBe('2:05');
    expect(shownTotal({}, 7)).toBe('7');
  });
});

describe('lo que pidieron quienes la probaron', () => {
  it('una pareja sin nombre propio se llama como sus jugadores', () => {
    const pair = { id: 1, name: 'Equipo 1', playerIds: [11, 12], total: 0, placement: null };
    expect(sideName({ ...pair, leaguePoints: null }, names)).toBe('Ana y Bea');
    expect(sideName({ ...pair, name: 'Las Leonas', leaguePoints: null }, names)).toBe('Las Leonas');
  });

  it('con la partida decidida dice quién ha llegado y ya no pide otra ronda', () => {
    const base = match('ROUND_POINTS', { target: 100 });
    render(
      <MatchSheet
        match={{ ...base, state: { ...base.state, finished: true, reason: 'TARGET' } }}
        names={names}
        actions={actions()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Ana ha llegado al objetivo.');
    expect(screen.queryByRole('region', { name: 'Apuntar' })).not.toBeInTheDocument();
  });

  it('con varias rondas la tabla suma el total, y quien no puntúa no enseña «+0»', () => {
    const base = match('ROUND_POINTS');
    base.entries.push({ ...base.entries[0], id: 902, number: 2 });
    render(<MatchSheet match={finished(base)} names={names} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows.at(-1)).toHaveTextContent('Total0510');
    const result = screen.getByRole('region', { name: 'Resultado' });
    expect(result).toHaveTextContent('+3 puntos');
    expect(result).not.toHaveTextContent('+0');
  });

  it('en los dardos avisa de que pasarse de cero no resta', () => {
    const base = match('ROUND_POINTS', { mode: 'COUNTDOWN', start: 301, target: 301 });
    render(<MatchSheet match={base} names={names} actions={actions()} />);
    expect(screen.getByText('Quien se pasa de cero no resta nada en esa ronda.')).toBeVisible();
  });
});
