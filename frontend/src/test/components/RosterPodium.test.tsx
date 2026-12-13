import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import RosterPodium from '../../components/RosterPodium';
import { RosterProfileContext } from '../../components/RosterFaces';

const places = [
  { playerId: 1, name: 'Ana', value: '4 puntos · 1 victoria' },
  { playerId: 2, name: 'Marta', value: '3 puntos · 1 podio' },
  { playerId: 3, place: 2, name: 'Jokin', value: '3 puntos · 1 podio' },
  { playerId: 4, name: 'Bea', value: '0 puntos' },
];

it('shows the top three on the shared sticker, with what each mode celebrates', () => {
  render(<RosterPodium places={places} label="Podio de la liga" />);
  const podium = screen.getByLabelText('Podio de la liga');
  expect(podium.querySelectorAll('.sticker')).toHaveLength(3);
  expect(screen.getByText('1 victoria')).toBeInTheDocument();
  // El empate conserva su puesto, y nadie ve «0 pts» donde van victorias o premios.
  expect(screen.getAllByText('2.º')).toHaveLength(2);
  expect(screen.queryByText(/pts/)).not.toBeInTheDocument();
  expect(screen.queryByText('Bea')).not.toBeInTheDocument();
  // Sin perfiles a mano, el cromo no promete nada al pulsarlo.
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('opens the player profile from the sticker, by click or keyboard', () => {
  const open = vi.fn();
  render(
    <RosterProfileContext.Provider value={open}>
      <RosterPodium places={places} label="Podio de la liga" />
    </RosterProfileContext.Provider>,
  );
  const sticker = screen.getByRole('button', {
    name: 'Ver el perfil de Ana: 1.º, 4 puntos · 1 victoria',
  });
  fireEvent.click(sticker);
  fireEvent.keyDown(sticker, { key: 'Enter' });
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenLastCalledWith({ playerId: 1, name: 'Ana' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
