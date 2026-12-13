import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PokerInviteDialog from '../../components/poker/PokerInviteDialog';

vi.mock('../../components/InviteQr', () => ({ default: () => <p>QR</p> }));

const league = { name: 'Sábados', joinCode: 'P0KER8' };

it('invitar a la liga enseña el código y comparte el enlace de la liga', () => {
  render(<PokerInviteDialog league={league} onClose={() => {}} />);
  expect(screen.getByRole('dialog', { name: 'Invitar a la liga' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copiar el código P0KER8' })).toBeInTheDocument();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
  const shared = decodeURIComponent(String(open.mock.calls[0][0]));
  expect(shared).toContain('/join/P0KER8');
  expect(shared).not.toContain('torneo=');
  open.mockRestore();
});

it('el enlace de un torneo lleva su id y no enseña el código ni los ajustes de la liga', () => {
  render(
    <PokerInviteDialog
      league={league}
      tournament={{ id: 31, date: '2026-12-12' }}
      onClose={() => {}}
    />,
  );
  expect(screen.getByRole('dialog', { name: 'Invitar al torneo' })).toBeInTheDocument();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
  expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain('/join/P0KER8?torneo=31');
  expect(screen.queryByRole('button', { name: /Copiar el código/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  open.mockRestore();
});
