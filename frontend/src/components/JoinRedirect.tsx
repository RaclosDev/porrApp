import toast from 'react-hot-toast';
import { celebrate } from '../utils/celebrate';
import LoadError from './LoadError';
import PaperLoading from './PaperLoading';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AuthPanel from './AuthPanel';
import { FormError } from './Field';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSession } from '../context/leagueData';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { fetchGroupInvitationPreview, joinGroup } from '../services/api';
import { myGroupsQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { LeagueAvatar, UserAvatar } from './Avatar';
import MatchWall from './landing/MatchWall';
import { errorMessage } from '../utils/errors';
import { isApiError, isCodeRejection } from '../services/apiError';
import type { Group } from '../types/api';
import { isMatchBasedFormat } from '../utils/poolFormat';
import { isScoreboardLeague } from '../utils/scoreboardLeague';
import { claimBoardPlayer } from '../services/endpoints/board';
import { fetchPokerLeague, setPokerAttendance } from '../services/endpoints/poker';
import { safeLocal } from '../services/safeStorage';
import { TO_PENDING } from '../utils/toPending';

/** Dónde empieza la liga recién abierta: las de jornadas en sus jornadas; el resto, en el inicio. */
const landingOf = (tableLeague: boolean, poolFormat?: string | null) =>
  !tableLeague && isMatchBasedFormat(poolFormat) ? '/jornadas' : '/';

/** El enlace de un torneo de póker abre ese torneo en inicio y pregunta allí si te apuntas. */
const pokerInvitationLanding = (tournamentId: number) => `/?torneo=${tournamentId}&invitacion=1`;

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
 * Quien acepta el enlace de un torneo de póker queda apuntado. Si ya se está jugando (entrar es pagar y
 * sentarse), está lleno o ya no existe, no se le apunta: la liga se lo enseña y decide allí.
 */
async function attendInvited(queryClient: QueryClient, groupId: number, tournamentId: number) {
  try {
    const league = await fetchPokerLeague(String(groupId));
    const session = league.upcoming?.find(({ id }) => id === tournamentId);
    if (!session || session.startedAt !== null || league.myPlayerId === null) return false;
    if (!session.entries.some(({ playerId }) => playerId === league.myPlayerId)) {
      const updated = await setPokerAttendance(groupId, tournamentId, true);
      queryClient.setQueryData(queryKeys.poker(String(groupId)), updated);
    }
    return true;
  } catch {
    return false;
  }
}

const FORMAT_NAMES: Record<string, string> = {
  SURVIVOR: 'Superviviente',
  MATCH_DAY: 'Por jornadas',
  SEASON: 'Temporada completa',
  GRAND_PRIX: 'Gran Premio a Gran Premio',
};

/** A qué se juega, en una línea. */
function gameLine(preview: Group): string {
  if (preview.kind === 'TOURNAMENT') return 'Torneo de seguimiento';
  if (preview.kind === 'POKER') return 'Liga de póker';
  if (isScoreboardLeague(preview)) return 'Juego de mesa';
  const format = FORMAT_NAMES[preview.poolFormat ?? ''] ?? 'Cuadro del torneo';
  return `${preview.competitionName || 'Fútbol'} · ${format}`;
}

/** Nombres que se escriben junto a las caras; el resto se cuenta. */
const NAMED = 2;

/** Quién hay ya dentro: las caras y, debajo, los primeros nombres y cuántos más. */
function InvitationPeople({
  members,
  total,
}: {
  members: NonNullable<Group['invitationMembers']>;
  total?: number | null;
}) {
  if (members.length === 0) return null;
  const names = members.slice(0, NAMED).map(({ name }) => name);
  const others = Math.max(total ?? 0, members.length) - names.length;
  const text =
    others > 0
      ? `${names.join(', ')} y ${total ? `${others} más` : 'más gente'}`
      : `${names.join(' y ')} ya ${names.length === 1 ? 'está' : 'están'} dentro`;
  return (
    <div className="invite-people">
      <span className="invite-people__faces" aria-hidden="true">
        {members.map(({ name, avatarUrl }, index) => (
          <UserAvatar key={`${name}-${index}`} url={avatarUrl} name={name} size={40} />
        ))}
      </span>
      <p className="invite-people__names">{text}</p>
    </div>
  );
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
  const { isAuthenticated, userName, changeGroup } = useSession();
  const signedIn = isAuthenticated && Boolean(userName);
  const signIn = useGoogleSignIn({ navigateAfterLogin: false });
  const appleSignIn = useAppleSignIn({ navigateAfterLogin: false });
  const joining = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invitation = useQuery({
    queryKey: queryKeys.invitation(normalizedCode),
    queryFn: () => fetchGroupInvitationPreview(normalizedCode),
    enabled: Boolean(normalizedCode),
    retry: false,
  });
  const membership = useQuery(myGroupsQuery(signedIn));
  const preview = invitation.data;

  // Se guarda solo para quien aún tiene que entrar o crear su cuenta, y con la invitación ya comprobada:
  // otras pantallas traen aquí mientras exista. Con la sesión puesta basta la dirección, y volver atrás
  // tiene que dejar salir. Un fallo de red o del servidor no olvida la de quien no ha entrado.
  const invitationValid = Boolean(preview);
  const rejected = isApiError(invitation.error) && isCodeRejection(invitation.error.status);
  useEffect(() => {
    if (!normalizedCode || joining.current) return;
    if (rejected || (signedIn && !busy)) safeLocal.removeItem('pendingJoinCode');
    else if (invitationValid) safeLocal.setItem('pendingJoinCode', normalizedCode);
  }, [normalizedCode, rejected, invitationValid, signedIn, busy]);

  // Una liga de juegos de mesa no tiene jornadas: su inicio es el marcador.
  const scoreboard = isScoreboardLeague(preview);
  const poker = preview?.kind === 'POKER';
  const tournament = preview?.kind === 'TOURNAMENT';

  useEffect(() => {
    if (!signedIn || !preview || joining.current) return;
    const existing = membership.data?.find((group) => String(group.id) === String(preview.id));
    if (!existing) return;
    safeLocal.removeItem('pendingJoinCode');
    joining.current = true;
    void claimInvited(queryClient, scoreboard ? invitedPlayer : null, existing.id).finally(() => {
      // Sigue marcado: al navegar cambia `navigate` y el efecto no debe volver a entrar.
      if (!tournament) changeGroup(String(existing.id));
      navigate(
        tournament
          ? `/torneos/${existing.id}`
          : poker && invitedTournament
            ? pokerInvitationLanding(invitedTournament)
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
      safeLocal.removeItem('pendingJoinCode');
      await claimInvited(queryClient, scoreboard ? invitedPlayer : null, group.id);
      const attending =
        poker && invitedTournament !== null
          ? await attendInvited(queryClient, Number(group.id), invitedTournament)
          : false;
      if (!tournament) changeGroup(String(group.id));
      // Quien entra por un enlace no sabía si había funcionado: se le dice dónde está.
      toast.success(
        `Has entrado en «${group.name}»${attending ? ' y quedas apuntado al torneo' : ''}`,
      );
      joined = true;
      // Hito: la primera vez que se entra en esta liga se celebra (una vez por liga y dispositivo).
      celebrate({ key: `join-${group.id}` });
      navigate(
        tournament
          ? `/torneos/${group.id}`
          : poker && invitedTournament
            ? attending
              ? `/?torneo=${invitedTournament}`
              : pokerInvitationLanding(invitedTournament)
            : landingOf(scoreboard || poker, group.poolFormat || preview.poolFormat),
        { replace: true, state: TO_PENDING },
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

  const unavailable = rejected || !normalizedCode;

  return (
    <div className="landing-page fam">
      {/* El mismo muro y la misma tarjeta que /login: quien llega por un enlace ve ya la app. */}
      <div className="fam-hero landing-muro landing-muro--auth">
        <MatchWall />
        <div className="fam-auth">
          <section className="fam-access invite-card">
            {invitation.isPending && normalizedCode ? (
              <PaperLoading label="Cargando invitación" embedded />
            ) : null}
            {preview && (
              <>
                <header className="invite-card__head">
                  <LeagueAvatar url={preview.imageUrl} name={preview.name} size={80} />
                  <p className="invite-card__eyebrow">
                    {tournament
                      ? 'Te han invitado a seguir'
                      : poker && invitedTournament
                        ? 'Te han invitado a un torneo de póker en'
                        : 'Te han invitado a'}
                  </p>
                  <h1 className="fam-access__title invite-card__title">{preview.name}</h1>
                  <p className="invite-card__game">{gameLine(preview)}</p>
                  <InvitationPeople
                    members={preview.invitationMembers ?? []}
                    total={preview.memberCount}
                  />
                </header>
                {busy ? (
                  <p role="status" className="invite-card__status">
                    {tournament ? 'Abriendo el torneo…' : 'Entrando en la liga…'}
                  </p>
                ) : signedIn ? (
                  <button
                    type="button"
                    className="fam-access__btn fam-access__btn--primary"
                    onClick={() => accept()}
                    disabled={membership.isPending}
                  >
                    {tournament
                      ? 'Seguir el torneo'
                      : poker && invitedTournament
                        ? 'Unirme y apuntarme'
                        : 'Unirme a la liga'}
                  </button>
                ) : (
                  <AuthPanel
                    family
                    unified
                    hideHeading
                    intent="signup"
                    onGoogleSuccess={(response) => accept(() => signIn(response))}
                    onApple={() => accept(appleSignIn)}
                    signInOptions={{ navigateAfterLogin: false }}
                    onSignedIn={() => accept()}
                    shape="rectangular"
                  />
                )}
              </>
            )}
            {unavailable ? (
              <div role="alert" className="invite-card__head">
                <h1 className="fam-access__title invite-card__title">
                  Esta invitación no está disponible
                </h1>
                <p className="invite-card__game">Pide un nuevo enlace a quien te invitó.</p>
              </div>
            ) : (
              invitation.isError &&
              !preview && (
                <LoadError
                  message="No se ha podido abrir la invitación."
                  onRetry={invitation.refetch}
                />
              )
            )}
            {error && <FormError>{error}</FormError>}
          </section>
          <button
            type="button"
            className="fam-access__btn fam-access-demo"
            disabled={busy}
            onClick={() => {
              safeLocal.removeItem('pendingJoinCode');
              navigate('/', { replace: true });
            }}
          >
            {unavailable ? 'Ir al inicio' : 'Ahora no'}
          </button>
        </div>
      </div>
    </div>
  );
}
