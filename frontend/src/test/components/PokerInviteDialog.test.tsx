import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PokerInviteDialog from '../../components/poker/PokerInviteDialog';

const league = { name: 'Sábados', joinCode: 'P0KER8' };

it('la administración abre la organización de torneos a todos los miembros', () => {
  const onEveryoneOrganizes = vi.fn();
  render(
    <PokerInviteDialog
      league={{ ...league, admin: true, everyoneOrganizes: false }}
      onEveryoneOrganizes={onEveryoneOrganizes}
      onClose={() => {}}
    />,
  );
  const toggle = screen.getByRole('switch', { name: /Todos organizan/ });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  expect(onEveryoneOrganizes).toHaveBeenCalledWith(true);
});

it('quien no administra no ve el ajuste', () => {
  render(
    <PokerInviteDialog
      league={{ ...league, admin: false, everyoneOrganizes: true }}
      onEveryoneOrganizes={vi.fn()}
      onClose={() => {}}
    />,
  );
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});

it('el enlace de un torneo lleva su id y no enseña los ajustes de la liga', () => {
  render(
    <PokerInviteDialog
      league={{ ...league, admin: true, everyoneOrganizes: false }}
      onEveryoneOrganizes={vi.fn()}
      tournament={{ id: 31, date: '2026-12-12' }}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole('dialog', { name: 'Invitar al torneo' })).toBeInTheDocument();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
  expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain('/join/P0KER8?torneo=31');
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  open.mockRestore();
});
