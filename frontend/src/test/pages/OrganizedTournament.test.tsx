import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OrganizedTournamentPage from '../../pages/OrganizedTournament';
import CreateTournament from '../../pages/CreateTournament';
import TournamentSetup from '../../components/tournament/TournamentSetup';
import MatchEditor from '../../components/tournament/MatchEditor';
import {
  changeTournament,
  createOrganizedTournament,
  fetchOrganizedTournament,
  type OrganizedTournament,
} from '../../services/endpoints/organizedTournaments';
import { ApiError } from '../../services/apiError';
import { optionLabels, setValue } from '../selectMenu';
import { historySettled } from '../historySettled';
import { answerConfirm, useConfirmStore } from '../../utils/confirmAction';

vi.mock('../../services/endpoints/organizedTournaments', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/organizedTournaments')>()),
  fetchOrganizedTournament: vi.fn(),
  createOrganizedTournament: vi.fn(),
  changeTournament: vi.fn(),
}));
vi.mock('../../components/InviteQr', () => ({ default: () => <p>QR del torneo</p> }));
beforeEach(() => void vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined));
afterEach(() => vi.resetAllMocks());
beforeEach(() => window.history.replaceState(null, ''));

const fixture = (): OrganizedTournament => ({
  id: 42,
  name: 'Copa de verano',
  activity: 'Petanca',
  participantType: 'PAIR',
  format: 'LEAGUE',
  published: false,
  canEdit: true,
  publicId: 'public-key',
  revision: 3,
  winPoints: 3,
  drawPoints: 1,
  lossPoints: 0,
  participants: [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Bea' },
  ],
  matches: [
    {
      id: 'm',
      round: 1,
      position: 0,
      homeId: 'a',
      awayId: 'b',
      homeScore: 13,
      awayScore: 8,
      outcome: 'HOME',
      bye: false,
      scheduledAt: '2026-11-11T17:00:00Z',
      venue: 'La plaza',
    },
  ],
  standings: [
    {
      participantId: 'a',
      played: 1,
      won: 1,
      drawn: 0,
      lost: 0,
      scored: 13,
      conceded: 8,
      points: 3,
    },
    {
      participantId: 'b',
      played: 1,
      won: 0,
      drawn: 0,
      lost: 1,
      scored: 8,
      conceded: 13,
      points: 0,
    },
  ],
});
function renderPage(publicView = false, create = false) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })}
    >
      <MemoryRouter
        initialEntries={[create ? '/torneos/nuevo' : publicView ? '/t/public-key' : '/torneos/42']}
      >
        <Routes>
          <Route path="/torneos/nuevo" element={<CreateTournament />} />
          <Route path="/torneos/:id" element={<OrganizedTournamentPage />} />
          <Route path="/t/:publicId" element={<OrganizedTournamentPage publicView />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('renders public standings, dates and participants without management controls', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({ ...fixture(), published: true });
  renderPage(true);
  expect(await screen.findByRole('heading', { name: 'Copa de verano' })).toBeInTheDocument();
  expect(fetchOrganizedTournament).toHaveBeenCalledWith('public-key', true);
  expect(screen.getByRole('row', { name: /Ana/ })).toHaveTextContent('13');
  expect(screen.getByText(/La plaza/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Editar encuentro|Publicar torneo/ }),
  ).not.toBeInTheDocument();
});

it('does not show unpublished data and can retry a failed public read', async () => {
  vi.mocked(fetchOrganizedTournament).mockRejectedValue(
    new Error('Este torneo no está publicado.'),
  );
  renderPage(true);
  expect(await screen.findByRole('heading', { name: 'Torneo no disponible' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('no está publicado');
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({ ...fixture(), published: true });
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('heading', { name: 'Copa de verano' })).toBeInTheDocument();
});

it('un doble toque en «Retirar publicación» no la vuelve a publicar', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({ ...fixture(), published: true });
  vi.mocked(changeTournament).mockResolvedValue({ ...fixture(), published: false, revision: 4 });
  renderPage();
  const button = await screen.findByRole('button', { name: 'Retirar publicación' });
  fireEvent.pointerDown(button);
  fireEvent.click(button, { detail: 1 });
  await waitFor(() => expect(button).toHaveTextContent('Publicar torneo'));
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.pointerDown(button);
  fireEvent.click(button, { detail: 2 });
  expect(changeTournament).toHaveBeenCalledTimes(1);
});

it('publishes using the loaded revision and shows a shareable link', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(fixture());
  vi.mocked(changeTournament).mockResolvedValue({ ...fixture(), published: true, revision: 4 });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Publicar torneo' }));
  await waitFor(() =>
    expect(changeTournament).toHaveBeenCalledWith(42, 'publication', 'PUT', {
      published: true,
      revision: 3,
    }),
  );
  expect(await screen.findByRole('button', { name: 'Retirar publicación' })).toBeInTheDocument();
  expect(screen.getByLabelText('Enlace público')).toHaveValue(
    `${window.location.origin}/t/public-key`,
  );
});

it('opens an empty tournament directly in setup', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({
    ...fixture(),
    participants: [],
    matches: [],
    standings: [],
  });
  renderPage();

  expect(await screen.findByRole('tab', { name: 'Participantes' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.getByRole('textbox', { name: 'Nombre del participante' })).toBeVisible();
});

it('un resultado rechazado y lo escrito siguen ahí al actualizar los datos', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(fixture());
  vi.mocked(changeTournament).mockRejectedValue(new Error('El torneo ha cambiado.'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Editar encuentro/ }));
  fireEvent.change(screen.getByLabelText('Marcador de Ana'), { target: { value: '14' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('El torneo ha cambiado');
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(14);
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar datos' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(14);
});

it('shows the winner and automatic byes in a public knockout', async () => {
  const t = fixture();
  t.format = 'KNOCKOUT';
  t.matches[0].bye = true;
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(t);
  renderPage(true);
  expect(await screen.findByText(/Ganador del torneo/)).toHaveTextContent('Ana');
  expect(screen.getByText(/Pase automático/)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Clasificación' })).not.toBeInTheDocument();
});

it('creates a draft with trimmed names and retains its idempotency key on retry', async () => {
  vi.mocked(createOrganizedTournament)
    .mockRejectedValueOnce(new Error('Sin conexión'))
    .mockResolvedValue(fixture());
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(fixture());
  renderPage(false, true);
  fireEvent.change(screen.getByLabelText('Nombre del torneo'), { target: { value: ' Copa ' } });
  fireEvent.change(screen.getByLabelText('Deporte o juego'), { target: { value: ' Petanca ' } });
  setValue(screen.getByLabelText('Participan'), 'PAIR');
  fireEvent.click(screen.getByRole('button', { name: 'Crear torneo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión');
  fireEvent.click(screen.getByRole('button', { name: 'Crear torneo' }));
  expect(await screen.findByRole('heading', { name: 'Copa de verano' })).toBeInTheDocument();
  const calls = vi.mocked(createOrganizedTournament).mock.calls;
  expect(calls[0][0]).toEqual({
    name: 'Copa',
    activity: 'Petanca',
    participantType: 'PAIR',
    creationKey: expect.any(String),
  });
  expect(calls[1][0].creationKey).toBe(calls[0][0].creationKey);
});

it('adds, renames, reorders and removes participants before generating a seeded bracket', async () => {
  const t = fixture();
  t.matches = [];
  t.format = 'MANUAL';
  const update = vi.fn().mockResolvedValue(true);
  render(<TournamentSetup tournament={t} update={update} busy={false} />);
  fireEvent.change(screen.getByLabelText('Nombre del participante'), {
    target: { value: ' Clara ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Añadir' }));
  await waitFor(() => expect(screen.getByLabelText('Nombre del participante')).toHaveValue(''));
  expect(update).toHaveBeenLastCalledWith('participants', 'POST', { name: 'Clara' });
  fireEvent.change(screen.getByLabelText('Nombre de Ana'), { target: { value: 'Ana María' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre de Ana' }));
  expect(update).toHaveBeenLastCalledWith('participants/a', 'PUT', { name: 'Ana María' });
  fireEvent.click(screen.getByRole('button', { name: 'Bajar a Ana' }));
  expect(update).toHaveBeenLastCalledWith('order', 'PUT', { participantIds: ['b', 'a'] });
  fireEvent.click(screen.getByRole('button', { name: 'Quitar a Bea' }));
  expect(update).toHaveBeenLastCalledWith('participants/b', 'DELETE');
  setValue(screen.getByLabelText('Formato'), 'KNOCKOUT');
  setValue(screen.getByLabelText('Crear cuadro'), 'SEEDED');
  fireEvent.click(screen.getByRole('button', { name: 'Generar cuadro' }));
  expect(update).toHaveBeenLastCalledWith('schedule', 'POST', {
    format: 'KNOCKOUT',
    draw: 'SEEDED',
    legs: 1,
    winPoints: 3,
    drawPoints: 1,
    lossPoints: 0,
  });
});

it('swaps generated bracket positions only before play begins', () => {
  const t = fixture();
  t.format = 'KNOCKOUT';
  t.matches[0].outcome = null;
  const update = vi.fn().mockResolvedValue(true);
  const view = render(<TournamentSetup tournament={t} update={update} busy={false} />);
  setValue(screen.getByLabelText('Mover participante'), 'a');
  setValue(screen.getByLabelText('Intercambiar con'), 'b');
  fireEvent.click(screen.getByRole('button', { name: 'Intercambiar posiciones' }));
  expect(update).toHaveBeenLastCalledWith('positions', 'PUT', { firstId: 'a', secondId: 'b' });
  t.matches[0].outcome = 'HOME';
  view.rerender(<TournamentSetup tournament={t} update={update} busy={false} />);
  expect(screen.queryByRole('button', { name: 'Intercambiar posiciones' })).not.toBeInTheDocument();
});

it('supports results without a score, dates and deliberate result clearing', async () => {
  const t = fixture();
  t.format = 'KNOCKOUT';
  const update = vi.fn().mockResolvedValue(true),
    close = vi.fn();
  render(
    <MatchEditor
      tournament={t}
      match={t.matches[0]}
      update={update}
      busy={false}
      close={close}
      leave={close}
    />,
  );
  expect(optionLabels(screen.getByLabelText('Resultado'))).not.toContain('Empate');
  fireEvent.change(screen.getByLabelText('Marcador de Ana'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Marcador de Bea'), { target: { value: '' } });
  setValue(screen.getByLabelText('Resultado'), 'AWAY');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(update).toHaveBeenLastCalledWith(
    'matches/m/result',
    'PUT',
    {
      homeScore: null,
      awayScore: null,
      outcome: 'AWAY',
    },
    t.matches[0],
  );
  fireEvent.click(screen.getByRole('button', { name: 'Borrar resultado' }));
  expect(update).toHaveBeenLastCalledWith(
    'matches/m/result',
    'PUT',
    {
      homeScore: null,
      awayScore: null,
      outcome: null,
    },
    t.matches[0],
  );
});

it('shows the private tournament to invited members without editing or publishing controls', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({
    ...fixture(),
    canEdit: false,
    publicId: null,
  });
  renderPage();
  expect(await screen.findByRole('heading', { name: 'Copa de verano' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Publicar torneo' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Participantes' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Editar encuentro/ })).toBeNull();
});

/** Una liga de tres jornadas con las dos primeras jugadas. */
const threeRounds = (): OrganizedTournament => {
  const t = fixture();
  const [match] = t.matches;
  t.matches = [1, 2, 3].map((round) => ({
    ...match,
    id: `m${round}`,
    round,
    ...(round === 3 ? { homeScore: null, awayScore: null, outcome: null } : {}),
  }));
  return t;
};

it('se abre en la primera jornada con algo por jugar, o en la última', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(threeRounds());
  const view = renderPage();
  expect(await screen.findByRole('button', { name: 'Jornada: Jornada 3' })).toBeVisible();
  view.unmount();
  const done = threeRounds();
  done.matches = done.matches.slice(0, 2);
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(done);
  renderPage();
  expect(await screen.findByRole('button', { name: 'Jornada: Jornada 2' })).toBeVisible();
});

it('un fallo al releer deja el torneo a la vista; si ya no está publicado, lo quita', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchOrganizedTournament).mockResolvedValue({ ...fixture(), published: true });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/t/public-key']}>
        <Routes>
          <Route path="/t/:publicId" element={<OrganizedTournamentPage publicView />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Copa de verano' });
  const again = async (status: number) => {
    vi.mocked(fetchOrganizedTournament).mockRejectedValue(new ApiError(status, 'Fallo'));
    await act(() => client.refetchQueries());
  };
  await again(502);
  await waitFor(() => expect(client.getQueryCache().getAll()[0]?.state.status).toBe('error'));
  expect(screen.getByRole('heading', { name: 'Copa de verano' })).toBeInTheDocument();
  await again(404);
  expect(await screen.findByRole('heading', { name: 'Torneo no disponible' })).toBeInTheDocument();
});

it('«Guardar» envía el marcador y el horario, cada uno con la revisión del anterior', async () => {
  const t = threeRounds();
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(t);
  const after = { ...t, revision: 4, matches: t.matches.map((m) => ({ ...m })) };
  Object.assign(after.matches[2], { homeScore: 5, awayScore: 2, outcome: 'HOME' });
  vi.mocked(changeTournament)
    .mockResolvedValueOnce(after)
    .mockRejectedValueOnce(new Error('El servidor no responde.'))
    .mockResolvedValueOnce({ ...after, revision: 5 });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Editar encuentro/ }));
  fireEvent.change(screen.getByLabelText('Marcador de Ana'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Marcador de Bea'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Lugar o mesa'), { target: { value: 'Pista 2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  // El segundo envío falla: el aviso sale dentro del editor y lo escrito sigue ahí.
  const alert = await screen.findByRole('alert');
  expect(screen.getByRole('region', { name: 'Editar encuentro' })).toContainElement(alert);
  expect(screen.getByLabelText('Lugar o mesa')).toHaveValue('Pista 2');
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(5);
  // Al reintentar sale solo lo que falta.
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByLabelText('Lugar o mesa')).not.toBeInTheDocument());
  const details = { scheduledAt: '2026-11-11T17:00:00.000Z', venue: 'Pista 2', revision: 4 };
  expect(vi.mocked(changeTournament).mock.calls).toEqual([
    [42, 'matches/m3/result', 'PUT', { homeScore: 5, awayScore: 2, outcome: null, revision: 3 }],
    [42, 'matches/m3', 'PUT', details],
    [42, 'matches/m3', 'PUT', details],
  ]);
});

it('el editor abierto enseña lo que cambia por fuera sin pisar lo que se escribe', () => {
  const t = fixture();
  const [match] = t.matches;
  const editor = (m: typeof match) => (
    <MatchEditor
      tournament={t}
      match={m}
      update={vi.fn()}
      busy={false}
      close={vi.fn()}
      leave={vi.fn()}
    />
  );
  const view = render(editor({ ...match, homeScore: null, awayScore: null, outcome: null }));
  fireEvent.change(screen.getByLabelText('Lugar o mesa'), { target: { value: 'Pista 2' } });
  view.rerender(editor(match));
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(13);
  expect(screen.getByLabelText('Lugar o mesa')).toHaveValue('Pista 2');
});

/** Un servidor con su revisión, como el de verdad, donde también guarda otro organizador. */
function sharedServer(start: OrganizedTournament) {
  const server = { now: start };
  const other = (id: string, change: Partial<OrganizedTournament['matches'][number]>) => {
    server.now = {
      ...server.now,
      revision: server.now.revision + 1,
      matches: server.now.matches.map((m) => (m.id === id ? { ...m, ...change } : m)),
    };
  };
  vi.mocked(fetchOrganizedTournament).mockImplementation(() => Promise.resolve(server.now));
  vi.mocked(changeTournament).mockImplementation((_id, path, _method, data) => {
    const { revision, ...sent } = data as { revision: number; homeScore?: number };
    if (revision !== server.now.revision)
      return Promise.reject(new ApiError(409, 'El torneo ha cambiado.'));
    const [, id = '', isResult] = path.split('/');
    other(id, isResult && sent.homeScore != null ? { ...sent, outcome: 'HOME' } : sent);
    return Promise.resolve(server.now);
  });
  const match = (id: string) => server.now.matches.find((m) => m.id === id);
  return { other, match };
}
const noResult = { homeScore: null, awayScore: null, outcome: null };
const sixFive = { homeScore: 6, awayScore: 5, outcome: 'HOME' } as const;

async function openLast(score?: [string, string]) {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Editar encuentro/ }));
  if (!score) return;
  fireEvent.change(screen.getByLabelText('Marcador de Ana'), { target: { value: score[0] } });
  fireEvent.change(screen.getByLabelText('Marcador de Bea'), { target: { value: score[1] } });
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
const closed = () =>
  waitFor(() => expect(screen.queryByLabelText('Marcador de Ana')).not.toBeInTheDocument());

it('dos organizadores en partidos distintos: se guardan los dos sin avisos', async () => {
  const { other, match } = sharedServer(threeRounds());
  await openLast(['8', '7']);
  other('m1', sixFive);
  save();
  await closed();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(match('m1')).toMatchObject(sixFive);
  expect(match('m3')).toMatchObject({ homeScore: 8, awayScore: 7 });
});

it('en el mismo partido no pisa al otro: lo dice, conserva lo escrito y deja guardar después', async () => {
  const { other, match } = sharedServer(threeRounds());
  await openLast(['8', '7']);
  other('m3', sixFive);
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('Otro organizador ha puesto 6–5');
  expect(match('m3')).toMatchObject(sixFive);
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(8);
  expect(screen.getByLabelText('Marcador de Bea')).toHaveValue(7);
  save();
  await closed();
  expect(match('m3')).toMatchObject({ homeScore: 8, awayScore: 7 });
});

it('si el otro ya ha puesto el mismo resultado, se da por guardado', async () => {
  const { other } = sharedServer(threeRounds());
  await openLast(['6', '5']);
  other('m3', sixFive);
  save();
  await closed();
  expect(changeTournament).toHaveBeenCalledTimes(1);
});

it('el otro borra el resultado mientras se corrige: avisa y no lo vuelve a poner solo', async () => {
  const { other, match } = sharedServer(fixture());
  await openLast(['14', '8']);
  other('m', noResult);
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('ha borrado el resultado');
  expect(match('m')).toMatchObject(noResult);
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(14);
});

it('borrar un resultado que el otro acaba de corregir no lo borra a ciegas', async () => {
  const { other, match } = sharedServer(fixture());
  await openLast();
  other('m', sixFive);
  fireEvent.click(screen.getByRole('button', { name: 'Borrar resultado' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('puesto 6–5');
  expect(match('m')).toMatchObject(sixFive);
  // Sin nada escrito, el editor enseña lo nuevo.
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(6);
});

it('la fecha que cambia el otro no se pisa al guardar solo el lugar', async () => {
  const { other, match } = sharedServer(threeRounds());
  await openLast();
  fireEvent.change(screen.getByLabelText('Lugar o mesa'), { target: { value: 'Pista 2' } });
  other('m3', { scheduledAt: '2026-11-12T19:00:00Z' });
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('la fecha o el lugar');
  save();
  await closed();
  expect(match('m3')).toMatchObject({
    scheduledAt: '2026-11-12T19:00:00.000Z',
    venue: 'Pista 2',
  });
});

it('un rechazo por otra causa no se repite', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(fixture());
  vi.mocked(changeTournament).mockRejectedValue(
    new ApiError(409, 'Hay un resultado en una ronda posterior.'),
  );
  await openLast(['1', '8']);
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('ronda posterior');
  expect(changeTournament).toHaveBeenCalledTimes(1);
});

it('si siempre se adelanta otro, deja de reintentar', async () => {
  const { other } = sharedServer(threeRounds());
  vi.mocked(changeTournament).mockImplementation(() => {
    other('m1', {});
    return Promise.reject(new ApiError(409, 'El torneo ha cambiado.'));
  });
  await openLast(['8', '7']);
  save();
  expect(await screen.findByRole('alert')).toHaveTextContent('El torneo ha cambiado');
  expect(changeTournament).toHaveBeenCalledTimes(4);
});

it.each(['Guardar', 'Borrar resultado', 'Cerrar edición'])(
  'con «%s» se vuelve al partido editado, a la misma altura',
  async (action) => {
    sharedServer(fixture());
    renderPage();
    const button = await screen.findByRole('button', { name: /Editar encuentro/ });
    const top = vi.spyOn(button, 'getBoundingClientRect');
    top.mockReturnValue({ top: 300 } as DOMRect);
    fireEvent.click(button);
    top.mockReturnValue({ top: 1200 } as DOMRect);
    fireEvent.click(screen.getByRole('button', { name: action }));
    await closed();
    expect(button).toHaveFocus();
    expect(window.scrollBy).toHaveBeenCalledWith({ top: 900, behavior: 'instant' });
  },
);

it('lo que apunta otro organizador llega solo, pero no mientras se edita', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { other } = sharedServer(fixture());
    renderPage();
    await screen.findByRole('button', { name: /Editar encuentro/ });
    other('m', { venue: 'Pista 7' });
    await act(() => vi.advanceTimersByTimeAsync(31000));
    expect(screen.getByText(/Pista 7/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Editar encuentro/ }));
    const reads = vi.mocked(fetchOrganizedTournament).mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(61000));
    expect(fetchOrganizedTournament).toHaveBeenCalledTimes(reads);
  } finally {
    vi.useRealTimers();
  }
});

it('la jornada elegida sigue al recargar o volver, y no se cuela en otro torneo', async () => {
  const two = fixture();
  two.matches.push(
    { ...two.matches[0], id: 'n', round: 2 },
    { ...two.matches[0], id: 'o', round: 3 },
  );
  two.matches[0] = { ...two.matches[0], homeScore: null, awayScore: null, outcome: null };
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(two);
  const first = renderPage();
  const picker = () => screen.findByRole('button', { name: /^Jornada: / });
  expect(await picker()).toHaveAccessibleName('Jornada: Jornada 1');
  setValue(await picker(), '3');
  await historySettled();
  first.unmount();
  const again = renderPage();
  expect(await picker()).toHaveAccessibleName('Jornada: Jornada 3');
  again.unmount();
  renderPage(true);
  expect(await picker()).toHaveAccessibleName('Jornada: Jornada 1');
});

it('con el marcador a medias, «Atrás» y cambiar de pestaña preguntan antes de perderlo', async () => {
  vi.mocked(fetchOrganizedTournament).mockResolvedValue(fixture());
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Editar encuentro/ }));
  await act(historySettled);
  // Sin nada escrito, «Atrás» solo cierra la edición.
  act(() => window.history.back());
  await waitFor(() => expect(screen.queryByLabelText('Marcador de Ana')).toBeNull());
  expect(screen.getByRole('tab', { name: 'Resultados' })).toBeInTheDocument();
  await act(historySettled);

  fireEvent.click(screen.getByRole('button', { name: /Editar encuentro/ }));
  fireEvent.change(screen.getByLabelText('Marcador de Ana'), { target: { value: '6' } });
  const asked = () => waitFor(() => expect(useConfirmStore.getState().request).not.toBeNull());
  await act(() => new Promise((done) => setTimeout(done, 50)));
  act(() => window.history.back());
  await asked();
  await act(async () => answerConfirm(false));
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(6);

  fireEvent.click(screen.getByRole('tab', { name: 'Participantes' }));
  await asked();
  await act(async () => answerConfirm(false));
  expect(screen.getByLabelText('Marcador de Ana')).toHaveValue(6);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar edición' }));
  await asked();
  await act(async () => answerConfirm(true));
  expect(screen.queryByLabelText('Marcador de Ana')).toBeNull();
  await act(historySettled);
});

it('al pasar a eliminatoria no se envían los puntos y las vueltas que ya no se ven', async () => {
  const update = vi.fn().mockResolvedValue(true);
  render(
    <TournamentSetup
      tournament={{ ...fixture(), format: 'MANUAL', matches: [] }}
      update={update}
      busy={false}
    />,
  );
  setValue(screen.getByRole('button', { name: /^Vueltas: / }), '2');
  fireEvent.change(screen.getByLabelText('Victoria'), { target: { value: '200' } });
  setValue(screen.getByRole('button', { name: /^Formato: / }), 'KNOCKOUT');
  fireEvent.click(screen.getByRole('button', { name: 'Generar cuadro' }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith('schedule', 'POST', {
      format: 'KNOCKOUT',
      draw: 'RANDOM',
      legs: 1,
      winPoints: 3,
      drawPoints: 1,
      lossPoints: 0,
    }),
  );
});
