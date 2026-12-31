import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import AdminRecaps from '../../components/admin/AdminRecaps';
import YearRecap from '../../pages/YearRecap';
import { ApiError } from '../../services/apiError';
import { fetchAdminRecaps, fetchRecap, recordRecapEvent } from '../../services/endpoints/recaps';
import { shareOrDownload } from '../../utils/shareImage';

vi.mock('../../services/endpoints/recaps', () => ({
  fetchRecap: vi.fn(),
  recordRecapEvent: vi.fn(),
  fetchAdminRecaps: vi.fn(),
}));
vi.mock('../../components/recap/recapImage', () => ({
  recapImage: vi.fn(() => Promise.resolve(new Blob())),
}));
vi.mock('../../utils/shareImage', () => ({ shareOrDownload: vi.fn() }));

const show = (ui: React.ReactNode, path = '/resumen/abc') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const page = (
  <Routes>
    <Route path="/resumen/:token" element={<YearRecap />} />
  </Routes>
);
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Tarjeta siguiente' }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockReturnValue(undefined);
  vi.mocked(recordRecapEvent).mockResolvedValue(undefined);
  vi.mocked(fetchRecap).mockResolvedValue({
    year: 2026,
    userId: 7,
    name: 'Marta',
    people: { 7: { name: 'Marta', avatarUrl: null } },
    leagues: { 3: '/api/groups/3/image/clave' },
    cards: [
      { tone: 'paper', faces: [7], title: 'Tu 2026, Marta' },
      {
        tone: 'blue',
        label: 'Liga de prueba',
        league: 3,
        pics: ['https://a.espncdn.com/i/teamlogos/soccer/500/99.png'],
        big: '7 de 7',
        title: 'con el Málaga',
        rows: [{ label: 'España', value: '1.º', icon: '/flags/es.svg', face: 7 }],
      },
      {
        tone: 'ink',
        title: 'El que va a más',
        rows: [{ label: 'LaLiga', value: '2.º de 9' }],
        shareable: true,
        action: { label: 'Entrar en porrApp', path: '/' },
      },
    ],
  });
});

it('enseña la foto de la liga y los escudos, y sigue igual si uno no carga', async () => {
  const { container } = show(page);
  await screen.findByRole('heading', { name: 'Tu 2026, Marta' });
  expect(container.querySelector('.recap-league')).toBeNull();
  next();
  expect(container.querySelector('.recap-league')).toHaveAttribute(
    'src',
    '/api/groups/3/image/clave',
  );
  expect(container.querySelector('.recap-rows .recap-flag')).toHaveAttribute(
    'src',
    '/flags/es.svg',
  );
  expect(container.querySelector('.recap-rows .recap-face')).toHaveTextContent('Ma');
  fireEvent.error(container.querySelector('.recap-crest')!);
  expect(container.querySelector('.recap-crest')).toBeNull();
  expect(screen.getByRole('heading', { name: 'con el Málaga' })).toBeInTheDocument();
});

it('pasa las tarjetas y apunta abrir, terminar y compartir una sola vez', async () => {
  vi.mocked(shareOrDownload).mockResolvedValue('shared');
  show(page);
  expect(await screen.findByRole('heading', { name: 'Tu 2026, Marta' })).toBeInTheDocument();
  expect(recordRecapEvent).toHaveBeenCalledExactlyOnceWith('abc', 'OPENED');
  next();
  expect(screen.getByText('7 de 7')).toBeInTheDocument();
  expect(recordRecapEvent).toHaveBeenCalledTimes(1);
  next();
  expect(recordRecapEvent).toHaveBeenLastCalledWith('abc', 'FINISHED');
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  await waitFor(() => expect(recordRecapEvent).toHaveBeenLastCalledWith('abc', 'SHARED'));
  expect(recordRecapEvent).toHaveBeenCalledTimes(3);
});

it('cerrar el menú de compartir no cuenta como compartido', async () => {
  vi.mocked(shareOrDownload).mockResolvedValue('cancelled');
  show(page);
  await screen.findByRole('heading', { name: 'Tu 2026, Marta' });
  next();
  next();
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Compartir' })).toBeEnabled());
  expect(recordRecapEvent).not.toHaveBeenCalledWith('abc', 'SHARED');
});

it('mirarlo desde el panel no cuenta como visita', async () => {
  show(page, '/resumen/abc?vista');
  await screen.findByRole('heading', { name: 'Tu 2026, Marta' });
  next();
  next();
  expect(recordRecapEvent).not.toHaveBeenCalled();
});

it('dice que un enlace que no existe ya no está disponible', async () => {
  vi.mocked(fetchRecap).mockRejectedValue(new ApiError(404, 'x'));
  show(page);
  expect(await screen.findByRole('alert')).toHaveTextContent('ya no está disponible');
  expect(recordRecapEvent).not.toHaveBeenCalled();
});

it('el panel enseña primero quién no lo ha abierto', async () => {
  const seen = '2027-01-05T10:00:00Z';
  const row = { year: 2026, sentAt: null, lastOpenedAt: null, finishedAt: null, sharedAt: null };
  vi.mocked(fetchAdminRecaps).mockResolvedValue([
    { ...row, userId: 1, name: 'Ana', token: 'a', firstOpenedAt: seen, openCount: 2 },
    { ...row, userId: 2, name: 'Luis', token: 'b', firstOpenedAt: null, openCount: 0 },
  ]);
  show(<AdminRecaps />);
  expect(await screen.findByText(/Lo han visto 1 de 2/)).toBeInTheDocument();
  const names = screen.getAllByRole('link').map((link) => link.getAttribute('aria-label'));
  expect(names).toEqual(['Ver el resumen de Luis', 'Ver el resumen de Ana']);
  expect(screen.getByText('Sin abrir')).toBeInTheDocument();
});

it('si el navegador no deja sonar al abrir, la canción empieza con el primer toque', async () => {
  const play = vi.mocked(HTMLMediaElement.prototype.play);
  play.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
  show(page);
  await screen.findByRole('heading', { name: 'Tu 2026, Marta' });
  await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: /la música/ })).not.toBeInTheDocument();
  next();
  expect(await screen.findByRole('button', { name: 'Quitar la música' })).toBeInTheDocument();
  expect(play).toHaveBeenCalledTimes(2);
});
