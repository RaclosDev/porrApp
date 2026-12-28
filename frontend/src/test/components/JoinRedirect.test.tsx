import { appState } from '../context/leagueDataMock';
import type { ReactNode } from 'react';
import { appStateWith, group } from '../context/fixtures';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JoinRedirect from '../../components/JoinRedirect';
import { fetchGroupInvitationPreview, fetchMyGroups, joinGroup } from '../../services/api';
import { ApiError } from '../../services/apiError';
import { claimBoardPlayer } from '../../services/endpoints/board';
import {
  fetchPokerLeague,
  setPokerAttendance,
  type PokerLeagueData,
} from '../../services/endpoints/poker';
import toast from 'react-hot-toast';

const signIn = vi.hoisted(() => vi.fn());
const emailSignIn = vi.hoisted(() => vi.fn());
const changeGroup = vi.hoisted(() => vi.fn());
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useGoogleSignIn', () => ({
  useGoogleSignIn: () => signIn,
  useAppleSignIn: () => vi.fn(),
  useEmailSignIn: () => ({ signIn: emailSignIn, confirm: vi.fn() }),
  usePasskeySignIn: () => vi.fn(),
}));
vi.mock('../../hooks/usePasskeyAutoSignIn', () => ({
  usePasskeyAutoSignIn: vi.fn(),
  useConditionalPasskey: () => vi.fn(),
  usePasskeyButton: () => ({ busy: false, signIn: vi.fn() }),
}));
vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }: { children: ReactNode }) => children,
  GoogleLogin: ({ onSuccess }: { onSuccess: (response: { credential: string }) => void }) => (
    <button onClick={() => onSuccess({ credential: 'test' })}>Continuar con Google</button>
  ),
}));
vi.mock('../../services/endpoints/board', () => ({ claimBoardPlayer: vi.fn() }));
vi.mock('../../services/endpoints/poker', () => ({
  fetchPokerLeague: vi.fn(),
  setPokerAttendance: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/api', () => ({
  fetchGroupInvitationPreview: vi.fn(),
  fetchMyGroups: vi.fn(),
  joinGroup: vi.fn(),
}));
const league = group({ id: 42, name: 'Tebas League', poolFormat: 'MATCH_DAY' });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  appState.mockReturnValue(
    appStateWith({
      isAuthenticated: false,
      userName: '',
      changeGroup,
    }),
  );
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(league);
  vi.mocked(fetchMyGroups).mockResolvedValue([]);
  vi.mocked(joinGroup).mockResolvedValue(league);
  signIn.mockResolvedValue(true);
  emailSignIn.mockResolvedValue('signed-in');
});

function HomeProbe() {
  const { search } = useLocation();
  return <p>{search ? `Inicio ${search}` : 'Inicio de la liga'}</p>;
}

function showInvitation(path = '/join/abc123', state?: unknown) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter
        initialEntries={[{ pathname: path.split('?')[0], search: path.split('?')[1], state }]}
      >
        <Routes>
          <Route path="/join/:code" element={<JoinRedirect />} />
          <Route path="/jornadas" element={<p>Tu jornada</p>} />
          <Route path="/torneos/:id" element={<p>Panel del torneo</p>} />
          <Route path="/" element={<HomeProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('enseña quién hay dentro: los primeros nombres y cuántos más', async () => {
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue({
    ...league,
    competitionName: 'Fórmula 1',
    poolFormat: 'GRAND_PRIX',
    memberCount: 6,
    invitationMembers: ['Ana', 'Luis', 'Marta', 'Pablo', 'Elena'].map((name) => ({
      name,
      avatarUrl: null,
    })),
  });
  showInvitation();
  expect(await screen.findByText('Fórmula 1 · Gran Premio a Gran Premio')).toBeInTheDocument();
  expect(screen.getByText('Ana, Luis y 4 más')).toBeInTheDocument();
  expect(screen.getAllByTestId('avatar-generated')).toHaveLength(5);
});

it.each([
  [['Ana'], 'Ana ya está dentro'],
  [['Ana', 'Luis'], 'Ana y Luis ya están dentro'],
  // En una liga de póker o de juegos no se dice cuánta gente hay.
  [['Ana', 'Luis', 'Marta'], 'Ana, Luis y más gente'],
])('con %j dentro dice «%s»', async (names, text) => {
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue({
    ...league,
    invitationMembers: names.map((name) => ({ name, avatarUrl: null })),
  });
  showInvitation();
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it('mantiene la invitación y se une tras Google sin pasar por Mis ligas', async () => {
  showInvitation();
  expect(await screen.findByRole('heading', { name: 'Tebas League' })).toBeInTheDocument();
  expect(joinGroup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('ABC123');
  expect(changeGroup).toHaveBeenCalledWith('42');
  expect(localStorage.getItem('pendingJoinCode')).toBeNull();
});

it('una liga de juegos de mesa se une como cualquier otra y abre su marcador', async () => {
  const mus = group({
    id: 9,
    name: 'Mus de los jueves',
    poolFormat: 'MATCH_DAY',
    kind: 'SCOREBOARD',
  });
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(mus);
  vi.mocked(joinGroup).mockResolvedValue(mus);
  showInvitation();
  expect(await screen.findByText('Juego de mesa')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  // Sin jornadas: el inicio de la liga es el marcador.
  expect(await screen.findByText('Inicio de la liga')).toBeInTheDocument();
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('ABC123');
  expect(changeGroup).toHaveBeenCalledWith('9');
  expect(localStorage.getItem('pendingJoinCode')).toBeNull();
});

it('acepta una invitación a un torneo y lo abre sin cambiar la liga activa', async () => {
  const tournament = group({ id: 17, name: 'Torneo de verano', kind: 'TOURNAMENT' });
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(tournament);
  vi.mocked(joinGroup).mockResolvedValue(tournament);
  showInvitation();
  expect(await screen.findByText('Torneo de seguimiento')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  expect(await screen.findByText('Panel del torneo')).toBeInTheDocument();
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('ABC123');
  expect(changeGroup).not.toHaveBeenCalled();
});

it('no se une si falla el inicio de sesión y conserva el enlace', async () => {
  signIn.mockResolvedValue(false);
  showInvitation();
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar con Google' }));
  await waitFor(() => expect(signIn).toHaveBeenCalled());
  expect(joinGroup).not.toHaveBeenCalled();
  expect(localStorage.getItem('pendingJoinCode')).toBe('ABC123');
});

it('se une tras entrar con email', async () => {
  showInvitation();
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'nuevo@test.com' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'una-clave-larga' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
  expect(emailSignIn).toHaveBeenCalledWith('login', 'nuevo@test.com', 'una-clave-larga');
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('ABC123');
});

it('permite aceptar con sesión ya iniciada', async () => {
  appState.mockReturnValue(
    appStateWith({
      isAuthenticated: true,
      userName: 'Carlos',
      changeGroup,
    }),
  );
  showInvitation();
  const button = await screen.findByRole('button', { name: 'Unirme a la liga' });
  await waitFor(() => expect(button).not.toBeDisabled());
  expect(joinGroup).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
});

it('no vuelve a preguntar a quien ya ha tocado «Unirme» en otra pantalla', async () => {
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userName: 'Carlos', changeGroup }),
  );
  showInvitation('/join/abc123', { accepted: true });
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('ABC123');
});

it('abre directamente la liga de quien ya es miembro', async () => {
  appState.mockReturnValue(
    appStateWith({
      isAuthenticated: true,
      userName: 'Carlos',
      changeGroup,
    }),
  );
  vi.mocked(fetchMyGroups).mockResolvedValue([league]);
  showInvitation();
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
  expect(joinGroup).not.toHaveBeenCalled();
});

it('muestra una invitación inválida sin ofrecer acceso ni alta', async () => {
  vi.mocked(fetchGroupInvitationPreview).mockRejectedValue(new ApiError(404, 'No existe'));
  showInvitation();
  expect(await screen.findByRole('alert')).toHaveTextContent('Esta invitación no está disponible');
  expect(screen.queryByRole('button', { name: 'Continuar con Google' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  expect(joinGroup).not.toHaveBeenCalled();
});

it.each([500, 429, 0])(
  'un fallo pasajero (%i) no da la invitación por mala: deja reintentar y la abre',
  async (status) => {
    vi.mocked(fetchGroupInvitationPreview).mockRejectedValueOnce(new ApiError(status, 'Fallo'));
    showInvitation();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se ha podido abrir la invitación',
    );
    expect(screen.queryByText(/no está disponible/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Tebas League' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  },
);

it('con el enlace «este eres tú» se queda con el jugador apuntado a mano', async () => {
  const mus = group({ id: 9, name: 'Mus de los jueves', kind: 'SCOREBOARD' });
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(mus);
  vi.mocked(joinGroup).mockResolvedValue(mus);
  vi.mocked(claimBoardPlayer).mockRejectedValueOnce(new Error('Ya es de otro'));
  showInvitation('/join/abc123?jugador=77');
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar con Google' }));
  // Aunque no se pueda reclamar, se entra en la liga igual.
  expect(await screen.findByText('Inicio de la liga')).toBeInTheDocument();
  expect(claimBoardPlayer).toHaveBeenCalledExactlyOnceWith(9, 77);
});

it('en una liga normal el parámetro de jugador no hace nada', async () => {
  showInvitation('/join/abc123?jugador=77');
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar con Google' }));
  expect(await screen.findByText('Tu jornada')).toBeInTheDocument();
  expect(claimBoardPlayer).not.toHaveBeenCalled();
});

const pokerLeague = (startedAt: number | null) =>
  ({
    id: 7,
    myPlayerId: 4,
    upcoming: [{ id: 31, startedAt, entries: [] }],
  }) as unknown as PokerLeagueData;

it('quien acepta el enlace de un torneo entra en la liga y queda apuntado, con un solo aviso', async () => {
  const poker = group({ id: 7, name: 'Sábados', kind: 'POKER' });
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(poker);
  vi.mocked(joinGroup).mockResolvedValue(poker);
  vi.mocked(fetchPokerLeague).mockResolvedValue(pokerLeague(null));
  vi.mocked(setPokerAttendance).mockResolvedValue(pokerLeague(null));
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userName: 'Ana', changeGroup }));
  showInvitation('/join/p0ker8?torneo=31');
  const accept = await screen.findByRole('button', { name: 'Unirme y apuntarme' });
  // Abrir el enlace no apunta a nadie.
  expect(setPokerAttendance).not.toHaveBeenCalled();
  fireEvent.click(accept);
  expect(await screen.findByText('Inicio ?torneo=31')).toBeInTheDocument();
  expect(setPokerAttendance).toHaveBeenCalledExactlyOnceWith(7, 31, true);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith(
    'Has entrado en «Sábados» y quedas apuntado al torneo',
  );
});

it('con el torneo ya en juego une a la liga y pregunta antes de sentarlo', async () => {
  const poker = group({ id: 7, name: 'Sábados', kind: 'POKER' });
  vi.mocked(fetchPokerLeague).mockResolvedValue(pokerLeague(5));
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(poker);
  vi.mocked(joinGroup).mockResolvedValue(poker);
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userName: 'Ana', changeGroup }));
  showInvitation('/join/p0ker8?torneo=31');
  fireEvent.click(await screen.findByRole('button', { name: 'Unirme y apuntarme' }));
  expect(await screen.findByText('Inicio ?torneo=31&invitacion=1')).toBeInTheDocument();
  expect(joinGroup).toHaveBeenCalledExactlyOnceWith('P0KER8');
  expect(setPokerAttendance).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Has entrado en «Sábados»');
});

it('quien ya es de la liga va al torneo sin quedar apuntado', async () => {
  const poker = group({ id: 7, name: 'Sábados', kind: 'POKER' });
  vi.mocked(fetchGroupInvitationPreview).mockResolvedValue(poker);
  vi.mocked(fetchMyGroups).mockResolvedValue([poker]);
  appState.mockReturnValue(appStateWith({ isAuthenticated: true, userName: 'Ana', changeGroup }));
  showInvitation('/join/p0ker8?torneo=31');
  expect(await screen.findByText('Inicio ?torneo=31&invitacion=1')).toBeInTheDocument();
  expect(joinGroup).not.toHaveBeenCalled();
});

it('una invitación caducada no se guarda y olvida la que hubiera', async () => {
  localStorage.setItem('pendingJoinCode', 'VIEJO1');
  vi.mocked(fetchGroupInvitationPreview).mockRejectedValue(new ApiError(404, 'No válida'));
  showInvitation();
  await screen.findByRole('alert');
  expect(localStorage.getItem('pendingJoinCode')).toBeNull();
});

it('un corte de red no olvida la invitación de quien aún no ha entrado', async () => {
  localStorage.setItem('pendingJoinCode', 'ABC123');
  vi.mocked(fetchGroupInvitationPreview).mockRejectedValue(new ApiError(0, 'Sin conexión'));
  showInvitation();
  await screen.findByRole('alert');
  expect(localStorage.getItem('pendingJoinCode')).toBe('ABC123');
});

it('con la sesión puesta, la invitación que se deja a medias no se queda guardada', async () => {
  localStorage.setItem('pendingJoinCode', 'ABC123');
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userName: 'Carlos', changeGroup }),
  );
  showInvitation();
  await screen.findByRole('button', { name: 'Unirme a la liga' });
  expect(localStorage.getItem('pendingJoinCode')).toBeNull();
});
