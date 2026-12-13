import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import PokerOrganizingSwitch from '../../components/poker/PokerOrganizingSwitch';

const api = vi.hoisted(() => ({ fetchPokerLeague: vi.fn(), setPokerOrganizing: vi.fn() }));
vi.mock('../../services/endpoints/poker', () => api);

beforeEach(() => {
  api.fetchPokerLeague.mockReset().mockResolvedValue({ id: 9, everyoneOrganizes: false });
  api.setPokerOrganizing.mockReset().mockResolvedValue({ id: 9, everyoneOrganizes: true });
});

it('abre la organización de torneos a todos los miembros y refleja lo guardado', async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PokerOrganizingSwitch leagueId={9} />
    </QueryClientProvider>,
  );
  const toggle = await screen.findByRole('switch', { name: /Todos organizan/ });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  await waitFor(() => expect(api.setPokerOrganizing).toHaveBeenCalledWith(9, true));
  await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
  expect(screen.getByText(/Cualquier miembro prepara/)).toBeInTheDocument();
});
