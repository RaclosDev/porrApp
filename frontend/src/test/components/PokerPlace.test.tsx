import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PokerPlaceChip from '../../components/poker/PokerPlaceChip';
import PokerSettingsForm from '../../components/poker/PokerSettingsForm';
import { placeFrom, savedPlaces } from '../../components/poker/pokerPlace';
import { upcomingTournamentWhen } from '../../components/poker/pokerFormat';
import { answerConfirm, useConfirmStore } from '../../utils/confirmAction';
import type { PokerSession, PokerSettings } from '../../services/endpoints/poker';

const settings: PokerSettings = {
  buyInCents: 1000,
  startingChips: 10000,
  rebuy: null,
  addOn: null,
  prizeShares: [100],
  levels: [{ small: 25, big: 50, ante: 0, minutes: 15 }],
};
const dani = { name: 'Casa de Dani', address: 'Calle Mayor 1, Madrid' };

function form(save: (...args: unknown[]) => Promise<boolean>, place?: typeof dani) {
  return render(
    <PokerSettingsForm
      date="2099-01-10"
      settings={settings}
      place={place}
      places={[dani, { name: 'El bar' }]}
      editing
      busy={false}
      onCancel={() => {}}
      onSave={save}
    />,
  );
}

it('rellena el lugar con un sitio de otro torneo y lo guarda con el torneo', async () => {
  const save = vi.fn().mockResolvedValue(true);
  form(save);
  const saved = within(screen.getByRole('group', { name: 'Lugares de otros torneos' }));
  fireEvent.click(saved.getByRole('button', { name: 'Casa de Dani' }));
  expect(screen.getByLabelText('Lugar (opcional)')).toHaveValue('Casa de Dani');
  expect(screen.getByLabelText('Dirección (opcional)')).toHaveValue('Calle Mayor 1, Madrid');
  expect(saved.getByRole('button', { name: 'Casa de Dani' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await vi.waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '2099-01-10',
      expect.anything(),
      dani,
      null,
      expect.anything(),
    ),
  );
});

it('al vaciar el lugar de un torneo, se guarda sin él', async () => {
  const save = vi.fn().mockResolvedValue(true);
  form(save, dani);
  fireEvent.change(screen.getByLabelText('Lugar (opcional)'), { target: { value: ' ' } });
  fireEvent.change(screen.getByLabelText('Dirección (opcional)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await vi.waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '2099-01-10',
      expect.anything(),
      null,
      null,
      expect.anything(),
    ),
  );
});

it('la ficha del lugar abre la dirección con los enlaces al mapa y a WhatsApp', () => {
  render(<PokerPlaceChip place={dani} />);
  fireEvent.click(screen.getByRole('button', { name: /Lugar: Casa de Dani/ }));
  const sheet = within(screen.getByRole('dialog', { name: 'Casa de Dani' }));
  expect(sheet.getByText('Calle Mayor 1, Madrid')).toBeInTheDocument();
  expect(sheet.getByRole('link', { name: 'Abrir en Google Maps' })).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=Calle%20Mayor%201%2C%20Madrid',
  );
  expect(sheet.getByRole('link', { name: 'Waze' })).toHaveAttribute(
    'href',
    'https://waze.com/ul?q=Calle%20Mayor%201%2C%20Madrid',
  );
  expect(sheet.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toContain(
    encodeURIComponent('Casa de Dani\nCalle Mayor 1, Madrid\nhttps://www.google.com/maps'),
  );
});

it('sin dirección busca el nombre del sitio; y los sitios guardados no se repiten', () => {
  render(<PokerPlaceChip place={{ name: 'Bar Manolo' }} />);
  fireEvent.click(screen.getByRole('button', { name: /Lugar: Bar Manolo/ }));
  expect(screen.getByRole('link', { name: 'Abrir en Google Maps' })).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=Bar%20Manolo',
  );
  expect(placeFrom('', ' Calle Mayor 1 ')).toEqual({ name: 'Calle Mayor 1', address: null });
  const at = (place?: PokerSession['place']) => ({ place }) as PokerSession;
  expect(
    savedPlaces([at(dani), at(null), at({ name: 'casa de dani' }), at({ name: 'El bar' })]),
  ).toEqual([dani, { name: 'El bar' }]);
});

it('guarda la hora del torneo y la enseña junto a la fecha', async () => {
  const save = vi.fn().mockResolvedValue(true);
  form(save);
  fireEvent.change(screen.getByLabelText('Hora (opcional)'), { target: { value: '21:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await vi.waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '2099-01-10',
      expect.anything(),
      null,
      '21:30',
      expect.anything(),
    ),
  );
  expect(upcomingTournamentWhen({ date: '2026-12-09', time: '21:30' })).toBe(
    'miércoles, 9 de diciembre · 21:30',
  );
  expect(upcomingTournamentWhen({ date: '2026-12-09', time: null })).toBe(
    'miércoles, 9 de diciembre',
  );
});

it('al editar con cambios sin guardar, «Volver» pregunta; sin cambios sale directamente', async () => {
  const onCancel = vi.fn();
  render(
    <PokerSettingsForm
      date="2099-01-10"
      settings={settings}
      editing
      busy={false}
      onCancel={onCancel}
      onSave={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(onCancel).toHaveBeenCalledTimes(1);

  fireEvent.change(screen.getByLabelText('Lugar (opcional)'), { target: { value: 'El bar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(useConfirmStore.getState().request?.title).toBe('¿Salir sin guardar?');
  await act(async () => answerConfirm(false));
  expect(onCancel).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  await act(async () => answerConfirm(true));
  expect(onCancel).toHaveBeenCalledTimes(2);
});
