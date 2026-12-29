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

it('puts everyone tied for a place on the same sticker, like the pools', () => {
  render(
    <RosterProfileContext.Provider value={vi.fn()}>
      <RosterPodium
        label="Podio de la liga"
        places={[
          { playerId: 1, place: 1, name: 'Marta', value: '4 puntos', tied: [places[1]] },
          { playerId: 2, place: 2, name: 'Jokin', value: '3 puntos', tied: [places[2]] },
          {
            playerId: 4,
            place: 3,
            name: 'Ana',
            value: '0 puntos · 0 victorias',
            tied: [
              { playerId: 4, name: 'Ana' },
              { playerId: 5, name: 'Beto' },
              { playerId: 6, name: 'Eva' },
            ],
          },
        ]}
      />
    </RosterProfileContext.Provider>,
  );
  expect(screen.getByText('Empate · 3')).toBeInTheDocument();
  // El empate no abre el perfil de uno solo: amplía el cromo con todos y lo que se celebra.
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Ver el cromo de Ana, Beto y Eva: 3.º, 0 puntos · 0 victorias',
    }),
  );
  expect(screen.getByRole('dialog')).toHaveTextContent('0 victorias');
});

it('shows every face of two tied pairs, each with its own name', () => {
  const pair = (first: number, names: [string, string]) => ({
    playerId: first,
    name: names.join(' y '),
    faces: names.map((name, index) => ({ playerId: first + index, name })),
  });
  const tied = [pair(1, ['Elena', 'Nuria']), pair(3, ['Leo', 'Marcos'])];
  const { container } = render(
    <RosterPodium label="Podio" places={[{ ...tied[0], place: 1, value: '8', tied }]} />,
  );
  expect(container.querySelector('.matchday-podium-faces')?.children).toHaveLength(4);
  expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
  expect(screen.getByText('Empate · 2')).toBeInTheDocument();
});

it('shrinks a big team to the faces that fit, with the rest counted', () => {
  const faces = ['Ana', 'Beto', 'Carla', 'Dani', 'Eva'].map((name, index) => ({
    playerId: index + 1,
    name,
  }));
  render(
    <RosterPodium
      label="Podio"
      places={[{ playerId: 1, place: 1, name: 'Los cinco', value: 'Ganado', faces }]}
    />,
  );
  expect(screen.getByText('+2')).toBeInTheDocument();
  expect(screen.queryByText(/Empate/)).not.toBeInTheDocument();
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
