import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PokerSettingsForm from '../../components/poker/PokerSettingsForm';
import {
  draftFrom,
  editedLevel,
  settingsToSave,
  withExtra,
} from '../../components/poker/settings/settingsDraft';
import type { PokerExtra, PokerSettings } from '../../services/endpoints/poker';

const level = (big: number) => ({ small: big / 2, big, ante: 0, minutes: 15 });
const settings: PokerSettings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: null,
  addOn: null,
  prizeShares: [60, 30, 10],
  prizesByEntries: false,
  levels: [50, 100, 200, 400, 800, 1600].map(level),
};

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const flip = (name: string | RegExp) => fireEvent.click(screen.getByRole('switch', { name }));
const write = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** El formulario abierto en «Premios». `mode`: preparar uno nuevo, editarlo o «Reglas» en juego. */
function openPrizes(mode: 'new' | 'edit' | 'playing', start = settings) {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <PokerSettingsForm
      date="2099-01-10"
      settings={start}
      editing={mode !== 'new'}
      inPlay={mode === 'playing'}
      busy={false}
      onCancel={vi.fn()}
      onSave={save}
    />,
  );
  click('Premios');
  return {
    async saved(): Promise<PokerSettings> {
      click(mode === 'new' ? 'Abrir inscripciones' : 'Guardar cambios');
      await vi.waitFor(() => expect(save).toHaveBeenCalled());
      return save.mock.calls[0][1];
    },
  };
}

describe.each(['new', 'edit', 'playing'] as const)('lo que un interruptor oculta (%s)', (mode) => {
  it('al apagar «Puntos de liga» no se guardan los puntos escritos', async () => {
    const form = openPrizes(mode);
    flip(/^Puntos de liga/);
    write('Puntos de liga del 1.º puesto', '20');
    flip(/^Puntos de liga/);
    expect((await form.saved()).prizePoints).toBeNull();
  });

  it('unos puntos ya guardados se pueden quitar con el interruptor', async () => {
    const form = openPrizes(mode, { ...settings, prizePoints: [20, 7, 1] });
    flip(/^Puntos de liga/);
    expect((await form.saved()).prizePoints).toBeNull();
  });

  it('el reparto a medias no impide volver a «Según las entradas» ni se guarda', async () => {
    const form = openPrizes(mode);
    write('Puesto 1 (%)', '50');
    click('Añadir premio');
    flip('Según las entradas');
    expect(await form.saved()).toMatchObject({ prizesByEntries: true, prizeShares: [60, 30, 10] });
  });

  it('al volver a encender reaparece lo escrito, y a la vista sí se comprueba y se guarda', async () => {
    const form = openPrizes(mode);
    flip(/^Puntos de liga/);
    write('Puntos de liga del 1.º puesto', '20');
    write('Puesto 1 (%)', '50');
    flip('Según las entradas');
    flip('Según las entradas');
    expect(screen.getByLabelText('Puntos de liga del 1.º puesto')).toHaveValue(20);
    click(mode === 'new' ? 'Abrir inscripciones' : 'Guardar cambios');
    expect(screen.getByRole('alert')).toHaveTextContent('debe sumar el 100 %');
    write('Puesto 1 (%)', '60');
    expect(await form.saved()).toMatchObject({
      prizePoints: [20, 3, 1],
      prizeShares: [60, 30, 10],
    });
  });
});

it('en juego conserva las cantidades fijas, salvo según las entradas', () => {
  const fixed = { ...settings, prizeAmounts: [3000, 1000] };
  const options = { anteEnabled: false, showPoints: false, playing: true, shares: [100] };
  expect(settingsToSave(fixed, options).prizeAmounts).toEqual([3000, 1000]);
  expect(settingsToSave(fixed, { ...options, playing: false }).prizeAmounts).toBeNull();
  expect(settingsToSave({ ...fixed, prizesByEntries: true }, options).prizeAmounts).toBeNull();
});

describe('descansos tras el corte de las compras', () => {
  const extra = (throughLevel: number): PokerExtra => ({
    costCents: 500,
    chips: 5000,
    limit: 1,
    throughLevel,
  });
  /** «n», un nivel; «D», un descanso. */
  const shape = ({ levels }: PokerSettings) => levels.map(({ big }) => (big ? 'n' : 'D')).join('');
  /** Mueve el corte de las recompras al final del nivel jugado `played`. */
  const cutAt = (from: PokerSettings, played: number) => {
    let count = 0;
    const index = from.levels.findIndex(({ big }) => big > 0 && ++count === played);
    return withExtra(from, 'rebuy', extra(index + 1));
  };

  it('mover el corte varias veces deja un solo descanso, tras el último', () => {
    let draft = withExtra(settings, 'rebuy', extra(4));
    expect(shape(draft)).toBe('nnnnDnn');
    for (const [played, expected] of [
      [5, 'nnnnnDn'],
      [2, 'nnDnnnn'],
      [3, 'nnnDnnn'],
    ] as const) {
      draft = cutAt(draft, played);
      expect(shape(draft)).toBe(expected);
      expect(draft.rebuy?.throughLevel).toBe(played);
    }
    draft = withExtra(draft, 'rebuy', null);
    expect(draft.levels).toEqual(settings.levels);
  });

  it('no toca los descansos que puso la persona ni el que ha cambiado a mano', () => {
    const own = { small: 0, big: 0, ante: 0, minutes: 20 };
    const start = {
      ...settings,
      levels: [...settings.levels.slice(0, 1), own, ...settings.levels.slice(1)],
    };
    let draft = withExtra(start, 'rebuy', extra(5));
    expect(shape(draft)).toBe('nDnnnDnn');
    draft = {
      ...draft,
      levels: draft.levels.map((one, i) => (i === 5 ? editedLevel(one, { minutes: 25 }) : one)),
    };
    draft = withExtra(draft, 'rebuy', null);
    expect(shape(draft)).toBe('nDnnnDnn');
  });

  it('el descanso compartido con el add-on se queda mientras alguien compre en él', () => {
    let draft = withExtra(withExtra(settings, 'rebuy', extra(3)), 'addOn', extra(3));
    expect(shape(draft)).toBe('nnnDnnn');
    draft = withExtra(draft, 'rebuy', null);
    expect(shape(draft)).toBe('nnnDnnn');
    expect(draft.addOn?.throughLevel).toBe(3);
    expect(shape(withExtra(draft, 'addOn', null))).toBe('nnnnnn');
  });

  it('elegir ese mismo descanso como corte no lo quita, y el add-on sigue en su nivel', () => {
    const draft = withExtra(withExtra(settings, 'addOn', extra(5)), 'rebuy', extra(2));
    expect(shape(withExtra(draft, 'rebuy', extra(3)))).toBe(shape(draft));
    const without = withExtra(draft, 'rebuy', null);
    expect(shape(without)).toBe('nnnnnDn');
    expect(without.addOn?.throughLevel).toBe(5);
  });

  it('lo que se envía no lleva la marca del descanso', () => {
    const draft = draftFrom({ ...settings, rebuy: extra(2) });
    const sent = settingsToSave(draft, {
      anteEnabled: false,
      showPoints: false,
      playing: false,
      shares: [100],
    });
    expect(shape(sent)).toBe('nnDnnnn');
    expect(sent.levels[2]).toStrictEqual({ minutes: 10, small: 0, big: 0, ante: 0 });
  });
});

it('ida y vuelta de «Según las entradas» no cambia los puntos de un dinero puesto a mano', async () => {
  const form = openPrizes('playing', {
    ...settings,
    prizeAmounts: [4000, 2000],
    pointsByEntries: true,
  });
  flip('Según las entradas');
  flip('Según las entradas');
  expect(await form.saved()).toMatchObject({ prizeAmounts: [4000, 2000], pointsByEntries: true });
});

it.each(['new', 'edit'] as const)(
  'una casilla vacía en otro paso no se envía: lleva a ella (%s)',
  async (mode) => {
    const form = openPrizes(mode);
    click('Ciegas');
    const minutes = () => screen.getAllByLabelText('Minutos')[2];
    fireEvent.change(minutes(), { target: { value: '' } });
    click('Torneo');
    click('Premios');
    click(mode === 'new' ? 'Abrir inscripciones' : 'Guardar cambios');
    expect(screen.getByRole('button', { name: 'Ciegas' })).toHaveAttribute('aria-current', 'step');
    await vi.waitFor(() => expect(minutes()).toBeVisible());
    fireEvent.change(minutes(), { target: { value: '20' } });
    click('Premios');
    expect((await form.saved()).levels[2].minutes).toBe(20);
  },
);
