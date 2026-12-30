import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchSheet from '../../components/board/MatchSheet';
import type { SheetActions } from '../../components/board/sheet/sheetTypes';
import type { BoardMatch, BoardRules, BoardSheet } from '../../services/endpoints/board';
import { confirmAction } from '../../utils/confirmAction';
import { finished, keptInMemory, match, names } from '../boardFixtures';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn(async () => false) }));

const act: SheetActions = {
  busy: false,
  add: vi.fn(),
  edit: vi.fn(),
  remove: vi.fn(),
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
};
const sheet = (current: BoardMatch) => <MatchSheet match={current} names={names} actions={act} />;
const type = (label: string | RegExp, value: string) => {
  const score = screen.queryByRole('button', { name: 'Poner puntuación' });
  if (score) fireEvent.click(score);
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
/** Otro cierra la partida: quien escribía ya no puede guardar. */
const closed = (base: BoardMatch): BoardMatch => ({ ...finished(base), canEdit: false });
/** Un apunte con los puntos que se digan, en el orden de los lados. */
const withPoints = (base: BoardMatch, points: (number | null)[]): BoardMatch => ({
  ...base,
  entries: base.entries.map((entry) => ({
    ...entry,
    values: entry.values.map((value, index) => ({
      ...value,
      points: points[index],
      won: false,
      extras: null,
    })),
  })),
});
const lost = /no está guardado/;

beforeEach(() => {
  vi.clearAllMocks();
  act.kept = keptInMemory();
});

describe('lo escrito cuando otro cierra la partida', () => {
  it.each<[string, BoardSheet, BoardRules, string | RegExp, (number | null)[]]>([
    ['resultado final', 'FINAL', {}, 'Puntos de Ana', [7, null, null]],
    ['tiempo', 'FINAL', { mode: 'TIME', direction: 'LOW' }, 'Segundos de Ana', [7, null, null]],
    ['cooperativo', 'COOP', {}, /Puntuación o nivel/, [7, null, null]],
  ])('%s: se queda y avisa; si es lo mismo, no', (_, kind, rules, label, mine) => {
    const open = match(kind, rules, { entries: [] });
    const { rerender, unmount } = render(sheet(open));
    type(label, '7');
    rerender(sheet(closed(match(kind, rules))));
    expect(screen.getByLabelText(label)).toHaveValue('7');
    expect(screen.getByText(lost)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Guardar/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Corregir/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Borrar lo escrito' }));
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    unmount();
    act.kept = keptInMemory();

    const again = render(sheet(open));
    type(label, '7');
    again.rerender(sheet(closed(withPoints(match(kind, rules), mine))));
    expect(screen.queryByText(lost)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  });

  it('reparto a mano: se queda y avisa; si es lo mismo, no', () => {
    const base = match('FINAL', { leagueSystem: 'MANUAL' });
    const { rerender, unmount } = render(sheet(base));
    type('Puntos de liga de Ana', '9');
    rerender(sheet(closed(base)));
    expect(screen.getByLabelText('Puntos de liga de Ana')).toHaveValue('9');
    expect(screen.getByText(/Otro ya ha repartido los puntos/)).toBeInTheDocument();
    unmount();
    act.kept = keptInMemory();

    const again = render(sheet(base));
    type('Puntos de liga de Ana', '3');
    type('Puntos de liga de Bea', '1');
    again.rerender(sheet(closed(base)));
    expect(screen.queryByText(lost)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Puntos de liga de Ana')).not.toBeInTheDocument();
  });

  it('una ronda a medias también se queda, y sigue ahí si se reabre', () => {
    const base = match('ROUND_POINTS');
    const { rerender } = render(sheet(base));
    type('Puntos de Ana', '40');
    rerender(sheet(closed(base)));
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('40');
    expect(screen.getByText(lost)).toBeInTheDocument();
    rerender(sheet(base));
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('40');
    expect(screen.queryByText(lost)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apuntar' })).toBeEnabled();
  });

  it('una corrección a medias se queda si otro cierra la partida o borra el apunte, y no se cambia por otra', () => {
    const one = match('ROUND_POINTS');
    const base = { ...one, entries: [...one.entries, { ...one.entries[0], id: 902, number: 2 }] };
    const { rerender } = render(sheet(base));
    fireEvent.click(screen.getByRole('button', { name: '1: corregir' }));
    const editor = () => screen.getByRole('group', { name: 'Corregir el apunte' });
    const ana = () => editor().querySelector<HTMLInputElement>('[aria-label="Puntos de Ana"]')!;
    fireEvent.change(ana(), { target: { value: '33' } });
    fireEvent.click(screen.getByRole('button', { name: '2: corregir' }));
    expect(ana()).toHaveValue('33');
    rerender(sheet({ ...base, entries: base.entries.slice(1) }));
    expect(ana()).toHaveValue('33');
    expect(screen.getByText(/Otro ha borrado este apunte/)).toBeInTheDocument();
    rerender(sheet(closed(base)));
    expect(ana()).toHaveValue('33');
    fireEvent.click(screen.getByRole('button', { name: 'Borrar lo escrito' }));
    expect(screen.queryByRole('group', { name: 'Corregir el apunte' })).not.toBeInTheDocument();
  });

  it('los datos extra que no dio tiempo a guardar siguen a la vista', () => {
    const base = match('ROUND_POINTS', {
      fields: [{ key: 'color', label: 'Color', scope: 'PLAYER', type: 'TEXT' }],
    });
    const { rerender } = render(sheet(base));
    fireEvent.change(screen.getByLabelText('Ana'), { target: { value: 'Rojo' } });
    rerender(sheet(closed(base)));
    expect(screen.getByLabelText('Ana')).toHaveValue('Rojo');
    expect(screen.getByText(lost)).toBeInTheDocument();
  });

  it('sin nada escrito no queda nada de lo que se estaba apuntando', () => {
    const base = match('ROUND_POINTS');
    const { rerender } = render(sheet(base));
    type('Puntos de Ana', '4');
    type('Puntos de Ana', '');
    rerender(sheet(closed(base)));
    expect(screen.queryByLabelText('Puntos de Ana')).not.toBeInTheDocument();
  });
});

describe('terminar o salir con algo escrito', () => {
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('la ronda sin apuntar se pregunta; cancelar no pierde nada y «Terminar sin ella» termina', async () => {
    const base = match('ROUND_POINTS');
    vi.mocked(act.finish).mockResolvedValue(true);
    const { rerender } = render(sheet(base));
    press('Terminar partida');
    expect(act.finish).toHaveBeenCalledTimes(1);
    expect(confirmAction).not.toHaveBeenCalled();

    type('Puntos de Ana', '40');
    press('Terminar partida');
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Hay una ronda sin apuntar',
          confirmLabel: 'Terminar sin ella',
        }),
      ),
    );
    expect(act.finish).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('40');

    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    press('Terminar partida');
    await waitFor(() => expect(act.finish).toHaveBeenCalledTimes(2));
    // Ya se ha dicho que sin ella: no se queda colgando como si la hubiera cerrado otro.
    rerender(sheet(closed(base)));
    expect(screen.queryByLabelText('Puntos de Ana')).not.toBeInTheDocument();
  });

  it('si no se pudo terminar, lo escrito sigue ahí', async () => {
    vi.mocked(act.finish).mockResolvedValue(false);
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    const base = match('ROUND_POINTS');
    const { rerender } = render(sheet(base));
    type('Puntos de Ana', '40');
    press('Terminar partida');
    await waitFor(() => expect(act.finish).toHaveBeenCalled());
    await waitFor(() => {
      rerender(sheet(closed(base)));
      expect(screen.getByLabelText('Puntos de Ana')).toHaveValue('40');
    });
  });

  it('«Repartir y terminar» y el aviso de partida decidida también preguntan', async () => {
    const { unmount } = render(sheet(match('ROUND_POINTS', { leagueSystem: 'MANUAL' })));
    type('Puntos de liga de Ana', '3');
    type('Puntos de Ana', '40');
    press('Repartir y terminar');
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));
    unmount();
    act.kept = keptInMemory();

    const base = match('ROUND_POINTS', { target: 100 });
    const decided = {
      ...base,
      state: { ...base.state, finished: true, reason: 'TARGET' as const },
    };
    render(sheet(decided));
    fireEvent.click(screen.getByRole('button', { name: '1: corregir' }));
    type('Puntos de Ana', '40');
    press('Terminar partida');
    await waitFor(() =>
      expect(confirmAction).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Hay una corrección sin guardar' }),
      ),
    );
    expect(act.finish).not.toHaveBeenCalled();
  });

  it('revancha y otro juego preguntan solo si queda algo escrito que otro dejó fuera', async () => {
    const base = match('ROUND_POINTS');
    const { rerender } = render(sheet(base));
    type('Puntos de Ana', '40');
    rerender(sheet(closed(base)));
    press('Revancha');
    press('Otro juego');
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    expect(act.rematch).not.toHaveBeenCalled();
    expect(act.newGame).not.toHaveBeenCalled();
    press('Borrar lo escrito');
    press('Revancha');
    expect(act.rematch).toHaveBeenCalled();
    expect(confirmAction).toHaveBeenCalledTimes(2);
  });
});
