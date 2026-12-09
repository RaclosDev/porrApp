import toast from 'react-hot-toast';
import PaperLoading from './PaperLoading';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AuthPanel from './AuthPanel';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAppContext } from '../context/AppContext';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { fetchGroupInvitationPreview, joinGroup } from '../services/api';
import { myGroupsQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { LeagueAvatar } from './Avatar';
import { errorMessage } from '../utils/errors';
import type { Group } from '../types/api';
import { isMatchBasedFormat } from '../utils/poolFormat';
import { isScoreboardLeague } from '../utils/scoreboardLeague';
import { claimBoardPlayer } from '../services/endpoints/board';
import { setPokerAttendance } from '../services/endpoints/poker';

/** Dónde empieza la liga recién abierta: las de jornadas en sus jornadas; el resto, en el inicio. */
const landingOf = (tableLeague: boolean, poolFormat?: string | null) =>
  !tableLeague && isMatchBasedFormat(poolFormat) ? '/jornadas' : '/';

/**
 * Quien entra con el enlace «este eres tú» de una liga de juegos de mesa hereda el histórico de ese
 * jugador; si no se puede (otro ya lo es o ya no existe), entra igual y lo elige en el inicio.
 */
async function claimInvited(
  queryClient: QueryClient,
  playerId: number | null,
  groupId: number | string,
) {
  if (!playerId) return;
  try {
    await claimBoardPlayer(Number(groupId), playerId);
    await queryClient.invalidateQueries({ queryKey: queryKeys.tracker(groupId) });
  } catch {
    // Se sigue sin reclamar.
  }
}

/**
 * Quien entra con el enlace de un torneo de póker queda apuntado a él. Si ya no se puede (lleno,
 * cerrado o borrado), entra igual en la liga y se le dice por qué.
 */
async function attendInvited(
  queryClient: QueryClient,
  tournamentId: number | null,
  groupId: number | string,
) {
  if (!tournamentId) return;
  try {
    const league = await setPokerAttendance(Number(groupId), tournamentId, true);
    queryClient.setQueryData(queryKeys.poker(groupId), league);
    toast.success('Te has apuntado al torneo');
  } catch (cause) {
    toast.error(errorMessage(cause, 'No se ha podido apuntarte al torneo. Hazlo desde la mesa.'));
  }
}

/** La invitación conserva su contexto durante el acceso y abre la liga al aceptar. */
export default function JoinRedirect() {
  const { code = '' } = useParams();
  const normalizedCode = code.trim().toUpperCase();
  const navigate = useNavigate();
  // En una liga de juegos de mesa, el jugador apuntado a mano que es quien abre el enlace.
  const [searchParams] = useSearchParams();
  const invitedPlayer = Number(searchParams.get('jugador')) || null;
  // En una liga de póker, el torneo al que apuntarse.
  const invitedTournament = Number(searchParams.get('torneo')) || null;
  const queryClient = useQueryClient();
  const { isAuthenticated, userName, changeGroup } = useAppContext();
  const signedIn = isAuthenticated && Boolean(userName);
  const signIn = useGoogleSignIn({ navigateAfterLogin: false });
  const appleSignIn = useAppleSignIn({ navigateAfterLogin: false });
  const joining = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invitation = useQuery({
    queryKey: ['invitation', normalizedCode],
    queryFn: () => fetchGroupInvitationPreview(normalizedCode),
    enabled: Boolean(normalizedCode),
    retry: false,
  });
  const membership = useQuery(myGroupsQuery(signedIn));
  const preview = invitation.data;

  useEffect(() => {
    if (normalizedCode) localStorage.setItem('pendingJoinCode', normalizedCode);
  }, [normalizedCode]);

  // Una liga de juegos de mesa no tiene jornadas: su inicio es el marcador.
  const scoreboard = isScoreboardLeague(preview);
  const poker = preview?.kind === 'POKER';
  const tournament = preview?.kind === 'TOURNAMENT';

  useEffect(() => {
    if (!signedIn || !preview || joining.current) return;
    const existing = membership.data?.find((group) => String(group.id) === String(preview.id));
    if (!existing) return;
    localStorage.removeItem('pendingJoinCode');
    joining.current = true;
    void Promise.all([
      claimInvited(queryClient, scoreboard ? invitedPlayer : null, existing.id),
      attendInvited(queryClient, poker ? invitedTournament : null, existing.id),
    ]).finally(() => {
      // Sigue marcado: al navegar cambia `navigate` y el efecto no debe volver a entrar.
      if (!tournament) changeGroup(String(existing.id));
      navigate(
        tournament
          ? `/torneos/${existing.id}`
          : landingOf(scoreboard || poker, preview.poolFormat || existing.poolFormat),
        { replace: true },
      );
    });
  }, [
    signedIn,
    preview,
    scoreboard,
    poker,
    tournament,
    membership.data,
    changeGroup,
    navigate,
    queryClient,
    invitedPlayer,
    invitedTournament,
  ]);

  /** @param signInFirst inicio de sesión que hacer antes de unirse; si falla, no se une */
  const accept = async (signInFirst?: () => Promise<boolean>) => {
    if (!preview || joining.current) return;
    joining.current = true;
    setBusy(true);
    setError('');
    let joined = false;
    try {
      if (signInFirst && !(await signInFirst())) return;
      const group = await joinGroup(normalizedCode);
      await queryClient.cancelQueries({ queryKey: queryKeys.myGroups() });
      queryClient.setQueryData<Group[]>(queryKeys.myGroups(true), (groups = []) => [
        ...groups.filter((item) => String(item.id) !== String(group.id)),
        group,
      ]);
      queryClient.setQueryData(queryKeys.group(String(group.id)), group);
      localStorage.removeItem('pendingJoinCode');
      await claimInvited(queryClient, scoreboard ? invitedPlayer : null, group.id);
      await attendInvited(queryClient, poker ? invitedTournament : null, group.id);
      if (!tournament) changeGroup(String(group.id));
      // Quien entra por un enlace no sabía si había funcionado: se le dice dónde está.
      toast.success(`Ya estás en «${group.name}»`);
      joined = true;
      navigate(
        tournament
          ? `/torneos/${group.id}`
          : landingOf(scoreboard || poker, group.poolFormat || preview.poolFormat),
        { replace: true },
      );
    } catch (cause) {
      setError(errorMessage(cause, 'No se ha podido entrar en la liga. Inténtalo de nuevo.'));
    } finally {
      // Tras unirse se queda marcado para que el efecto de «ya eres miembro» no repita la entrada.
      if (!joined) joining.current = false;
      setBusy(false);
    }
  };

  // Con llave de acceso en este dispositivo, se pide nada más ver la invitación y después se une.
  usePasskeyAutoSignIn(Boolean(preview) && !signedIn, () => void accept(), {
    navigateAfterLogin: false,
  });

  return (
    <section className="max-w-130 mx-auto my-8">
      <div className="paper-panel album-sheet p-6 sm:p-8 flex flex-col gap-5">
        <p className="marker-ink m-0">
          {tournament
            ? 'Te han invitado a seguir un torneo'
            : poker && invitedTournament
              ? 'Te han invitado a un torneo de póker'
              : 'Te han invitado a jugar'}
        </p>
        {invitation.isPending && normalizedCode ? (
          <PaperLoading label="Cargando invitación" embedded />
        ) : null}
        {preview && (
          <>
            <div className="flex items-center gap-4 min-w-0">
              <LeagueAvatar url={preview.imageUrl} name={preview.name} size={64} />
              <h1 className="poster-title text-2xl m-0 break-words min-w-0">{preview.name}</h1>
            </div>
            <p className="m-0 text-muted">
              {tournament
                ? 'Torneo de seguimiento'
                : poker
                  ? 'Liga de póker'
                  : scoreboard
                    ? 'Juego de mesa'
                    : `${preview.competitionName || 'Fútbol'} · ${
                        preview.poolFormat === 'SURVIVOR'
                          ? 'Superviviente'
                          : preview.poolFormat === 'MATCH_DAY'
                            ? 'Por jornadas'
                            : 'Cuadro del torneo'
                      }`}
            </p>
            {busy ? (
              <p role="status">
                {tournament ? 'Abriendo el torneo…' : 'Preparando tu entrada en la liga…'}
              </p>
            ) : signedIn ? (
              <button
                type="button"
                className="landing-btn landing-btn-ink"
                onClick={() => accept()}
                disabled={membership.isPending}
              >
                {tournament
                  ? 'Seguir el torneo'
                  : poker && invitedTournament
                    ? 'Apuntarme al torneo'
                    : 'Unirme a la liga'}
              </button>
            ) : (
              <AuthPanel
                intent="signup"
                hideHeading
                lede={
                  tournament
                    ? 'Crea tu cuenta o entra para ver el torneo.'
                    : `Crea tu cuenta o entra para unirte a esta liga. Después te llevaremos directamente ${poker ? (invitedTournament ? 'a la mesa y quedarás apuntado al torneo' : 'a la mesa') : scoreboard ? 'al marcador' : 'a tu porra'}.`
                }
                onGoogleSuccess={(response) => accept(() => signIn(response))}
                onApple={() => accept(appleSignIn)}
                signInOptions={{ navigateAfterLogin: false }}
                onSignedIn={() => accept()}
                shape="rectangular"
              />
            )}
          </>
        )}
        {(invitation.isError || !normalizedCode) && (
          <p role="alert">
            Esta invitación no está disponible. Pide un nuevo enlace a quien te invitó.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[#b91c1c]">
            {error}
          </p>
        )}
        <button
          type="button"
          className="landing-link self-start bg-transparent border-none cursor-pointer min-h-11"
          disabled={busy}
          onClick={() => {
            localStorage.removeItem('pendingJoinCode');
            navigate('/', { replace: true });
          }}
        >
          Ahora no
        </button>
      </div>
    </section>
  );
}
