import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import { finished, match, names } from '../boardFixtures';
import { confirmAction } from '../../utils/confirmAction';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn(async () => false) }));

function actions(overrides: Partial<SheetActions> = {}): SheetActions {
  return {
    busy: false,
    add: vi.fn().mockResolvedValue(true),
    edit: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    finish: vi.fn(),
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

describe('hoja de una partida', () => {
  it('puntos por ronda: marcador con lo que falta, Enter salta al siguiente y apunta', async () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={match('ROUND_POINTS', { direction: 'LOW', target: 100, atTarget: 'OUT' })}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.getByLabelText('Ana: 0')).toBeInTheDocument();
    expect(screen.getByText(/Quedan 100/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Puntos de Ana'), { target: { value: '7' } });
    fireEvent.keyDown(screen.getByLabelText('Puntos de Ana'), { key: 'Enter' });
    expect(screen.getByLabelText('Puntos de Bea')).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Puntos de Bea'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el signo de Bea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));

    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    const values = vi.mocked(sheet.add).mock.calls[0][0];
    expect(values.find((value) => value.sideId === 701)?.points).toBe(7);
    expect(values.find((value) => value.sideId === 702)?.points).toBe(-3);
  });

  it('en solitario con puntos a mano no se reparte nada, y se puede terminar', () => {
    const sheet = actions();
    const base = match('ROUND_POINTS', { leagueSystem: 'MANUAL' });
    render(
      <MatchSheet match={{ ...base, sides: [base.sides[0]] }} names={names} actions={sheet} />,
    );
    expect(screen.queryByRole('button', { name: /Repartir/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Terminar partida' }));
    expect(sheet.finish).toHaveBeenCalled();
  });

  it('un número que no se entiende o con decimales avisa y no se guarda', async () => {
    const sheet = actions();
    render(<MatchSheet match={match('ROUND_POINTS')} names={names} actions={sheet} />);
    const ana = screen.getByLabelText('Puntos de Ana');
    fireEvent.change(ana, { target: { value: '1,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('«1,5» no vale');
    expect(ana).toHaveFocus();
    expect(ana).toHaveAttribute('aria-invalid', 'true');
    expect(sheet.add).not.toHaveBeenCalled();

    fireEvent.change(ana, { target: { value: '1.250' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(vi.mocked(sheet.add).mock.calls[0][0][0].points).toBe(1250);
  });

  it('puntos de liga a mano: reabierta trae el reparto anterior, y todo en blanco se pregunta', async () => {
    const sheet = actions();
    const base = match('FINAL', { leagueSystem: 'MANUAL' });
    const reopened = {
      ...base,
      sides: base.sides.map((side, index) => ({ ...side, leaguePoints: [4, 0, 2][index] })),
    };
    const { unmount } = render(<MatchSheet match={reopened} names={names} actions={sheet} />);
    expect(screen.getByLabelText('Puntos de liga de Ana')).toHaveValue('4');
    fireEvent.click(screen.getByRole('button', { name: /Repartir/ }));
    expect(sheet.finish).toHaveBeenCalledWith({ 701: 4, 702: 0, 703: 2 });
    unmount();

    vi.mocked(sheet.finish).mockClear();
    vi.mocked(confirmAction).mockClear();
    render(<MatchSheet match={base} names={names} actions={sheet} />);
    fireEvent.click(screen.getByRole('button', { name: /Repartir/ }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Contarán como 0: Ana, Bea, Carlos' }),
      ),
    );
    expect(sheet.finish).not.toHaveBeenCalled();
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: /Repartir/ }));
    await waitFor(() => expect(sheet.finish).toHaveBeenCalledWith({ 701: 0, 702: 0, 703: 0 }));
  });

  it('por puntos: «1:30» o «5x» no se convierten en 130 ni en 5', async () => {
    const sheet = actions();
    render(<MatchSheet match={match('ROUND_POINTS')} names={names} actions={sheet} />);
    for (const text of ['1:30', '5x']) {
      fireEvent.change(screen.getByLabelText('Puntos de Ana'), { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(`«${text}» no vale`);
    }
    expect(sheet.add).not.toHaveBeenCalled();
  });

  it('con el teclado: el número de la ronda la abre, el foco pasa al formulario y vuelve', async () => {
    render(<MatchSheet match={match('ROUND_POINTS')} names={names} actions={actions()} />);
    const open = screen.getByRole('button', { name: '1: corregir' });
    open.focus();
    fireEvent.click(open);
    expect(screen.getByRole('group', { name: 'Corregir el apunte' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(open).toHaveFocus();
  });

  it('puntos de liga a mano: lo que no vale se queda escrito, avisa y no deja repartir', () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={match('FINAL', { leagueSystem: 'MANUAL' })}
        names={names}
        actions={sheet}
      />,
    );
    const ana = screen.getByLabelText('Puntos de liga de Ana');
    for (const text of ['2,5', '-3', '150']) {
      fireEvent.change(ana, { target: { value: text } });
      expect(ana).toHaveValue(text);
      expect(screen.getByRole('alert')).toHaveTextContent(
        `«${text}» no vale: un número entero de 0`,
      );
      expect(screen.getByRole('button', { name: /Repartir/ })).toBeDisabled();
    }
    fireEvent.change(ana, { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /Repartir/ }));
    expect(sheet.finish).toHaveBeenCalledWith({ 701: 100, 702: 0, 703: 0 });
  });

  it('datos extra: solo anota lo tocado y lo que llega de otro móvil se ve', () => {
    const sheet = actions();
    const base = match('ROUND_POINTS', {
      fields: [{ key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' }],
    });
    const { rerender } = render(<MatchSheet match={base} names={names} actions={sheet} />);
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: 'Rojo' } });
    expect(sheet.draftFields).toHaveBeenLastCalledWith({}, { 701: { color: 'Rojo' } });
    const sides = base.sides.map((side, index) =>
      index === 1 ? { ...side, fields: { color: 'Azul' } } : side,
    );
    rerender(<MatchSheet match={{ ...base, version: 2, sides }} names={names} actions={sheet} />);
    expect(screen.getByLabelText('Ana')).toHaveValue('Rojo');
    expect(screen.getByLabelText('Bea')).toHaveValue('Azul');
  });

  it('tocar un apunte lo corrige o lo borra', async () => {
    const sheet = actions();
    render(<MatchSheet match={match('ROUND_POINTS')} names={names} actions={sheet} />);
    const table = screen.getByRole('table');
    fireEvent.click(within(table).getAllByRole('row')[1]);
    expect(screen.getByText('Corregir ronda 1')).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText('Puntos de Ana')[1], { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await waitFor(() => expect(sheet.edit).toHaveBeenCalledWith(901, expect.any(Array)));
    await waitFor(() => expect(screen.queryByText('Corregir ronda 1')).not.toBeInTheDocument());

    fireEvent.click(within(table).getAllByRole('row')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Borrar este apunte' }));
    await waitFor(() => expect(sheet.remove).toHaveBeenCalledWith(901));
  });

  it('ganador: un toque en quien gana', async () => {
    const sheet = actions();
    render(
      <MatchSheet match={match('WINNER', {}, { entries: [] })} names={names} actions={sheet} />,
    );
    expect(screen.getByText('¿Quién ha ganado?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bea' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(vi.mocked(sheet.add).mock.calls[0][0].find((value) => value.won)?.sideId).toBe(702);
  });

  it('un resultado único reabierto sale relleno y se corrige, no se añade otro', async () => {
    const sheet = actions();
    const reopened = match('FINAL');
    render(<MatchSheet match={reopened} names={names} actions={sheet} />);
    fireEvent.change(screen.getAllByLabelText(/^Puntos de /)[0], { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }));
    await waitFor(() => expect(sheet.edit).toHaveBeenCalled());
    expect(vi.mocked(sheet.edit).mock.calls[0][0]).toBe(reopened.entries[0].id);
    expect(sheet.add).not.toHaveBeenCalled();
  });

  it('rondas ganadas y enfrentamiento al mejor de N preguntan quién gana', () => {
    const { unmount } = render(
      <MatchSheet match={match('ROUND_WINS', { target: 3 })} names={names} actions={actions()} />,
    );
    expect(screen.getByText('¿Quién gana esta ronda?')).toBeInTheDocument();
    unmount();
    render(<MatchSheet match={match('VERSUS', { target: 2 })} names={names} actions={actions()} />);
    expect(screen.getByText('¿Quién gana esta partida?')).toBeInTheDocument();
  });

  const duel = (gameName: string) => {
    const base = match('VERSUS', {}, { entries: [], gameName });
    return { ...base, sides: base.sides.slice(0, 2) };
  };

  it('un duelo se apunta de un toque: quien gana o empate', async () => {
    const sheet = actions();
    render(<MatchSheet match={duel('Ajedrez')} names={names} actions={sheet} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ana' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalledTimes(1));
    expect(vi.mocked(sheet.add).mock.calls[0][0]).toMatchObject([{ won: true }, { won: false }]);
    fireEvent.click(screen.getByRole('button', { name: 'Empate' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalledTimes(2));
    expect(vi.mocked(sheet.add).mock.calls[1][0]).toMatchObject([
      { won: false, points: 0 },
      { won: false, points: 0 },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Poner marcador' }));
    expect(screen.getByLabelText('Puntos de Ana')).toBeInTheDocument();
  });

  it('donde hay marcador se pide el marcador, sin signo', () => {
    render(<MatchSheet match={duel('EA Sports FC')} names={names} actions={actions()} />);
    expect(screen.getByLabelText('Puntos de Ana')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cambiar el signo/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Solo quién gana' }));
    expect(screen.getByText('¿Quién ha ganado?')).toBeInTheDocument();
  });

  it('en juego, la partida se quita desde la esquina de la mesa', () => {
    const sheet = actions();
    render(
      <MatchSheet match={{ ...duel('Ajedrez'), canDelete: true }} names={names} actions={sheet} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Quitar partida' }));
    expect(sheet.deleteMatch).toHaveBeenCalledOnce();
  });

  it('cooperativo: se gana o se pierde todos juntos', async () => {
    const sheet = actions();
    render(<MatchSheet match={match('COOP', {}, { entries: [] })} names={names} actions={sheet} />);
    const save = screen.getByRole('button', { name: 'Guardar resultado' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Hemos perdido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hemos ganado' }));
    fireEvent.change(screen.getByLabelText('Puntuación o nivel (opcional)'), {
      target: { value: '12' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(sheet.add).toHaveBeenCalledWith(
        [{ sideId: 701, points: 12, won: true, extras: null }],
        0,
      ),
    );
  });

  it('juegos: se apunta por mano o se gana el juego de golpe', async () => {
    const sheet = actions();
    const before = match('SETS', { setPoints: 40, target: 3, teams: 'TEAMS' });
    const { rerender } = render(<MatchSheet match={before} names={names} actions={sheet} />);
    const withHands = (hands: number) =>
      rerender(
        <MatchSheet
          match={{
            ...before,
            entries: [
              ...before.entries,
              ...Array.from({ length: hands }, (_, index) => ({
                ...before.entries[0],
                id: 950 + index,
              })),
            ],
          }}
          names={names}
          actions={sheet}
        />,
      );
    // En la mesa, los juegos y lo que lleva cada uno en este; en la hoja, solo lo que se apunta.
    const seats = within(screen.getByRole('list', { name: 'Marcador' })).getAllByRole('listitem');
    ['Ana', 'Bea', 'Carlos'].forEach((name, index) =>
      expect(seats[index]).toHaveTextContent(new RegExp(`${name}.*${index} / 40`)),
    );
    expect(
      within(screen.getByRole('region', { name: 'Apuntar' })).queryByLabelText('Bea: 1'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Gana el juego' })[0]);
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    // Si otro apunta detrás, deshacer borraría lo suyo: no se ofrece.
    withHands(2);
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();
    withHands(1);
    // Se apunta de un toque: unos segundos para deshacer el último apunte.
    const undo = await screen.findByRole('button', { name: 'Deshacer' });
    expect(screen.getByRole('status')).toHaveTextContent(/Juego para /);
    fireEvent.click(undo);
    expect(sheet.remove).toHaveBeenCalledExactlyOnceWith(950);
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();
  });

  it('juegos: una mano ganada de golpe sale como tal y al corregirla se marca, no se guarda sola', async () => {
    const sheet = actions();
    const base = match('SETS', { setPoints: 40, target: 3, teams: 'TEAMS' });
    const [first, second] = base.sides;
    const entry = {
      ...base.entries[0],
      id: 77,
      values: [
        { sideId: first.id, points: 0, won: true, extras: null },
        { sideId: second.id, points: 0, won: false, extras: null },
      ],
    };
    render(<MatchSheet match={{ ...base, entries: [entry] }} names={names} actions={sheet} />);
    expect(screen.getByText('Gana el juego', { selector: 'td' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Gana el juego', { selector: 'td' }).closest('tr')!);
    const edit = await screen.findByRole('button', { name: 'Guardar corrección' });
    const wins = screen.getAllByRole('button', { name: 'Gana el juego', pressed: true });
    expect(wins).toHaveLength(1);
    // Pasar el juego al otro lado se marca; se guarda con «Guardar corrección».
    fireEvent.click(screen.getAllByRole('button', { name: 'Gana el juego', pressed: false })[0]);
    expect(sheet.edit).not.toHaveBeenCalled();
    fireEvent.click(edit);
    await waitFor(() => expect(sheet.edit).toHaveBeenCalled());
    const values = vi.mocked(sheet.edit).mock.calls[0][1];
    expect(values.map((value) => value.won)).toEqual([false, true, false]);
  });

  it('resultado final: si falta alguien por apuntar lo pregunta, y guarda solo lo que se rellena', async () => {
    const sheet = actions();
    render(
      <MatchSheet match={match('FINAL', {}, { entries: [] })} names={names} actions={sheet} />,
    );
    fireEvent.change(screen.getByLabelText('Puntos de Carlos'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar resultado' }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Faltan puntos',
          message: expect.stringContaining('Ana'),
        }),
      ),
    );
    expect(sheet.add).not.toHaveBeenCalled();

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar resultado' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    const values = vi.mocked(sheet.add).mock.calls[0][0];
    expect(values.map((value) => value.points)).toEqual([null, null, 1]);
  });

  it('datos extra: contadores por ronda y datos de la partida y de cada jugador', async () => {
    const sheet = actions();
    render(
      <MatchSheet
        match={match('ROUND_POINTS', {
          fields: [
            { key: 'chinchon', label: 'Chinchón', scope: 'ROUND', type: 'NUMBER' },
            { key: 'mapa', label: 'Mapa', scope: 'MATCH', type: 'CHOICE', options: ['Base'] },
            { key: 'primero', label: 'Empieza', scope: 'PLAYER', type: 'BOOL' },
            { key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' },
          ],
        })}
        names={names}
        actions={sheet}
      />,
    );
    // Los contadores no puntúan: van plegados.
    expect(screen.queryByRole('button', { name: 'Sumar Chinchón a Ana' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chinchón' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sumar Chinchón a Ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sumar Chinchón a Ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Chinchón a Ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar' }));
    await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    expect(vi.mocked(sheet.add).mock.calls[0][0][0].extras).toEqual({ chinchon: 1 });

    // Son muchos campos: empiezan plegados para no empujar «Terminar partida» fuera de la pantalla.
    expect(screen.getByText('Datos extra').closest('details')).not.toHaveAttribute('open');

    fireEvent.change(screen.getByLabelText('Mapa'), { target: { value: 'Base' } });
    fireEvent.click(screen.getAllByLabelText('Empieza')[0]);
    fireEvent.change(screen.getAllByLabelText('Color')[1], { target: { value: 'Rojo' } });
    expect(sheet.draftFields).toHaveBeenLastCalledWith(
      { mapa: 'Base' },
      expect.objectContaining({ 701: { primero: 'true' }, 702: { color: 'Rojo' } }),
    );
  });

  it('cuando las reglas la dan por acabada, avisa y deja terminarla', () => {
    const sheet = actions();
    const base = match('ROUND_POINTS', { target: 100, atTarget: 'OUT' });
    render(
      <MatchSheet
        match={{ ...base, state: { ...base.state, finished: true, reason: 'LAST_STANDING' } }}
        names={names}
        actions={sheet}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Solo queda uno en pie.');
    fireEvent.click(screen.getByRole('button', { name: 'Terminar partida' }));
    expect(sheet.finish).toHaveBeenCalled();
  });

  it('en juego: terminar, enlace para mirar, cambiar equipos y quitar', () => {
    const sheet = actions({ regroup: vi.fn() });
    render(
      <MatchSheet
        match={match('ROUND_POINTS', { teams: 'TEAMS' }, { entries: [] })}
        names={names}
        actions={sheet}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enlace para mirar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar equipos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar partida' }));
    expect(sheet.watchLink).toHaveBeenCalled();
    expect(sheet.regroup).toHaveBeenCalled();
    expect(sheet.deleteMatch).toHaveBeenCalled();
  });

  it('terminada: quién gana con puntos de liga, revancha, otro juego, compartir y reabrir', () => {
    const sheet = actions();
    render(<MatchSheet match={finished(match('ROUND_POINTS'))} names={names} actions={sheet} />);
    expect(screen.getByText('Gana Ana')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resultado' })).toHaveTextContent('+3 puntos');
    expect(screen.getByText('Reabrir o borrar').closest('details')).not.toHaveAttribute('open');
    for (const name of ['Revancha', 'Otro juego', 'Compartir', 'Reabrir', 'Borrar partida']) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    expect(sheet.rematch).toHaveBeenCalled();
    expect(sheet.newGame).toHaveBeenCalled();
    expect(sheet.share).toHaveBeenCalled();
    expect(sheet.reopen).toHaveBeenCalled();
    expect(sheet.deleteMatch).toHaveBeenCalled();
  });

  it('«Gana el juego» con doble toque apunta un solo juego', async () => {
    const sheet = actions();
    render(<MatchSheet match={match('SETS')} names={names} actions={sheet} />);
    const win = screen.getAllByRole('button', { name: 'Gana el juego' })[0];
    // En otro punto que las demás pruebas: cuentan los toques de todas.
    const at = { clientX: 300, clientY: 300 };
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(win, at);
      fireEvent.click(win, { ...at, detail: i + 1 });
      await waitFor(() => expect(sheet.add).toHaveBeenCalled());
    }
    expect(sheet.add).toHaveBeenCalledTimes(1);
  });

  it('«Compartir» con doble toque comparte una sola vez', () => {
    const sheet = actions();
    render(<MatchSheet match={finished(match('ROUND_POINTS'))} names={names} actions={sheet} />);
    const share = screen.getByRole('button', { name: 'Compartir' });
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(share);
      fireEvent.click(share, { detail: i + 1 });
    }
    expect(sheet.share).toHaveBeenCalledTimes(1);
  });

  it('sin acciones es de solo lectura (quien mira sin cuenta)', () => {
    render(<MatchSheet match={match('ROUND_POINTS')} names={names} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('Toca un apunte para corregirlo.')).not.toBeInTheDocument();
  });

  it('cooperativo terminado y empate dicen quién gana', () => {
    const coop = finished(match('COOP'));
    const { unmount } = render(<MatchSheet match={coop} names={names} />);
    expect(screen.getByText('Ganaron todos')).toBeInTheDocument();
    unmount();
    const tie = finished(match('WINNER'));
    render(
      <MatchSheet
        match={{ ...tie, sides: tie.sides.map((side) => ({ ...side, placement: 1 })) }}
        names={names}
      />,
    );
    expect(screen.getByText('Empate')).toBeInTheDocument();
  });

  it('empatados en el primero ganan juntos; con puntos a mano distintos, cada uno los suyos en la lista', () => {
    const tie = finished(match('FINAL'));
    const sheet = (points: number[]) => (
      <MatchSheet
        match={{
          ...tie,
          sides: tie.sides.map((side, index) => ({
            ...side,
            placement: index < 2 ? 1 : 3,
            leaguePoints: points[index],
          })),
          state: { ...tie.state, sides: tie.state.sides.map((side) => ({ ...side, total: 4 })) },
        }}
        names={names}
      />
    );
    const { rerender } = render(sheet([2, 2, 0]));
    const rows = () =>
      within(screen.getByRole('list', { name: 'Cómo ha quedado la partida' })).getAllByRole(
        'listitem',
      );
    expect(screen.getByText('Ganan Ana y Bea')).toBeInTheDocument();
    expect(screen.getByText('+2 puntos')).toBeInTheDocument();
    expect(rows()).toHaveLength(3);
    rerender(sheet([5, 2, 0]));
    expect(screen.queryByText(/^\+\d puntos$/)).not.toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent('+5');
    expect(rows()[1]).toHaveTextContent('+2');
  });
});
