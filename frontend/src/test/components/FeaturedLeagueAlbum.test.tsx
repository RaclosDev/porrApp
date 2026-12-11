import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FeaturedLeagueAlbum from '../../components/landing/FeaturedLeagueAlbum';
import { useLandingData } from '../../hooks/useLandingData';

vi.mock('../../hooks/useLandingData', () => ({
  useLandingData: vi.fn(),
}));

const data = {
  leaders: [
    { rank: 1, userId: 10, name: 'Xegami', avatarUrl: null, total: 1905 },
    { rank: 2, userId: 11, name: 'Gonza', avatarUrl: null, total: 1680 },
    { rank: 3, userId: 12, name: 'Raclos', avatarUrl: null, total: 1500 },
    { rank: 4, userId: 13, name: 'Ana', avatarUrl: null, total: 1400 },
  ],
  leagueName: 'Liga abierta',
  participants: 21,
  champion: { team: 'España', count: 17, total: 21 },
  nextFixtures: [],
  loading: false,
  error: false,
};

const renderAlbum = () =>
  render(
    <MemoryRouter>
      <FeaturedLeagueAlbum />
    </MemoryRouter>,
  );

describe('FeaturedLeagueAlbum', () => {
  beforeEach(() => {
    vi.mocked(useLandingData).mockReturnValue(data);
  });

  it('shows every leader as a sticker and the most picked champion', () => {
    renderAlbum();
    const album = screen.getByRole('list', { name: 'Cromos de Liga abierta' });
    expect(within(album).getAllByRole('listitem')).toHaveLength(4);
    expect(album).not.toHaveAttribute('tabindex');
    expect(screen.getAllByText('Xegami').length).toBeGreaterThan(0);
    expect(screen.getByText('España campeona en 17 de 21 cuadros')).toBeInTheDocument();
  });

  it('tells the visitor when the ranking is not available', () => {
    vi.mocked(useLandingData).mockReturnValue({
      ...data,
      leaders: [],
      champion: null,
      error: true,
    });
    renderAlbum();
    expect(screen.getByRole('status')).toHaveTextContent('La clasificación no responde');
  });
});
