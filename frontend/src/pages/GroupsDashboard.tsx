import PaperLoading from '../components/PaperLoading';
import { useOnline } from '../services/connection';
import LoadError from '../components/LoadError';
import { useCallback, useState, useEffect, useRef } from 'react';
import GroupMembersModal from '../components/GroupMembersModal';
import LeagueRulesModal from '../components/LeagueRulesModal';
import toast from 'react-hot-toast';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import AuthPanel from '../components/AuthPanel';
import AccountUnavailable from '../components/AccountUnavailable';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { useGroupsDashboard } from '../hooks/useGroupsDashboard';
import GroupCard from '../components/groups/GroupCard';
import JoinGroupPanel from '../components/groups/JoinGroupPanel';
import CustomCompetitionEditor from '../components/groups/CustomCompetitionEditor';
import LeagueLockSection, { hasLeagueLockSetting } from '../components/groups/LeagueLockSection';
import LeagueMatchesSection, { hasMatchSelection } from '../components/groups/LeagueMatchesSection';
import { myTrackersQuery } from '../services/queries';
import { isScoreboardLeague } from '../utils/scoreboardLeague';
import type { Group, LeagueSummary } from '../types/api';
import { sortGroupsByRecent } from '../utils/groupOrder';
import EmptyIllustration from '../components/EmptyIllustration';
import { useFlip } from '../hooks/useFlip';
import { plural } from '../utils/format';
import { safeLocal } from '../services/safeStorage';

const pokerDay = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** El próximo torneo de una liga de póker en su tarjeta: «En juego» o «Mar, 29 dic · 21:00». */
function pokerDetail(summary: LeagueSummary | undefined) {
  if (!summary) return undefined;
  const next = summary.nextPoker;
  if (!next) return 'Sin torneo próximo';
  if (next.playing) return 'En juego';
  const day = pokerDay.format(new Date(`${next.date}T12:00:00`));
  const when = day.charAt(0).toUpperCase() + day.slice(1);
  return next.time ? `${when} · ${next.time.slice(0, 5)}` : when;
}

/** Mis ligas: crear, unirse con código y administrar. */
export default function GroupsDashboard() {
  const [selectedGroupForMembers, setSelectedGroupForMembers] = useState<Group | null>(null);
  const online = useOnline();
  const [selectedGroupForRules, setSelectedGroupForRules] = useState<Group | null>(null);
  const [selectedCustomCompetition, setSelectedCustomCompetition] = useState<Group | null>(null);
  // Desde el selector de liga, «Unirse con código» llega abierto (?unirse); desde crear liga, tras
  // crear una con competición personalizada, su gestión (?gestionar=<id>).
  const [searchParams, setSearchParams] = useSearchParams();
  const dropParams = useCallback(
    (...names: string[]) =>
      setSearchParams(
        (params) => {
          names.forEach((name) => params.delete(name));
          return params;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  const [showJoinModal, setShowJoinModal] = useState(() => searchParams.has('unirse'));

  const {
    groups,
    summaries,
    summariesLoading,
    loading,
    error,
    joinFailed,
    clearJoinError,
    groupsError,
    retryGroups,
    joinCode,
    setJoinCode,
    handleJoin,
    handleSaveGroupConfig,
    handleUploadGroupImage,
    handleRemoveGroupImage,
    handleDeleteGroup,
    handleEnterGroup,
    handleRepeatGroup,
    handleLeaveGroup,
    handleCopyCode,
    handleCopyLink,
    handleShareWhatsApp,
    userName,
    userId,
    isAuthenticated,
    activeGroupId,
  } = useGroupsDashboard();

  // De las ligas de juegos de mesa, cuántos juegan y cuántas partidas llevan.
  const trackers = useQuery(myTrackersQuery(isAuthenticated));
  const trackerList = trackers.data ?? [];

  const empty = !loading && !groupsError && groups.length === 0;
  const orderedGroups = sortGroupsByRecent(groups, activeGroupId);
  /** Lo que resume una liga de juegos en su tarjeta: cuántos juegan y cuánto se ha jugado. */
  const trackerDetail = (groupId: Group['id']) => {
    const tracker = trackerList.find((item) => String(item.id) === String(groupId));
    if (!tracker) return undefined;
    const players = plural(tracker.players, 'jugador', 'jugadores');
    const rounds =
      tracker.playing > 0
        ? `${tracker.playing} en juego`
        : plural(tracker.matches, 'partida', 'partidas');
    return `${players} · ${rounds}`;
  };
  // Al cambiar de liga activa o llegar actividad, las tarjetas se deslizan a su sitio (T10).
  const listRef = useFlip<HTMLUListElement>(orderedGroups.map((group) => group.id).join(','));

  // Se cierra con ✕, con Escape o con el mismo botón: el error de ese código se va con el panel.
  useEffect(() => {
    if (!showJoinModal) clearJoinError();
  }, [showJoinModal, clearJoinError]);

  // ?unirse se consume al abrir el modal, para que el selector pueda volver a abrirlo estando ya aquí.
  useEffect(() => {
    if (!searchParams.has('unirse')) return;
    setShowJoinModal(true);
    dropParams('unirse');
  }, [searchParams, dropParams]);

  /** Un cambio hecho en el panel abierto, salvo que entre tanto se haya abierto el de otra liga. */
  const patchOpenGroup = (changes: Partial<Group>) =>
    setSelectedGroupForMembers((prev) =>
      prev?.id === selectedGroupForMembers?.id && prev ? { ...prev, ...changes } : prev,
    );

  /** El nombre público puede repetirse; la administración pertenece al id de usuario. */
  const isGroupAdmin = (group: Group) =>
    Boolean(
      userId &&
      (String(group.adminUserId) === String(userId) ||
        group.adminUserIds?.some((id) => String(id) === String(userId))),
    );

  // Desde la portada de la liga, «Administrar» llega con ?administrar=<id>: se abre su panel.
  const administerId = searchParams.get('administrar');
  const groupToAdminister =
    groups.find((group) => String(group.id) === administerId && isGroupAdmin(group)) ?? null;
  // La liga cuyo panel se abrió desde la portada: al cerrarlo se vuelve a ella. El de otra se queda aquí.
  const [openedFromHome, setOpenedFromHome] = useState<Group['id'] | null>(null);
  const navigate = useNavigate();
  /** La portada es la entrada anterior, salvo que se abriera la dirección directamente. */
  const leaveToPrevious = () => {
    if ((window.history.state?.idx ?? 0) > 0) void navigate(-1);
    else void navigate('/', { replace: true });
  };
  useEffect(() => {
    if (!groupToAdminister) return;
    setSelectedGroupForMembers(groupToAdminister);
    setOpenedFromHome(searchParams.get('desde') === 'inicio' ? groupToAdminister.id : null);
    dropParams('administrar', 'desde');
  }, [groupToAdminister, searchParams, dropParams]);

  // Lo que cambie otro administrador (cuota, competiciones, permisos) llega al panel abierto. El nombre y
  // las normas no: el panel los compara con lo escrito y daría por cambiado lo que nadie ha tocado.
  const listedGroup = groups.find((group) => group.id === selectedGroupForMembers?.id);
  // Si la liga ya no está (te han expulsado o la han borrado), el panel se cierra.
  const listKnown = !loading && !groupsError;
  useEffect(() => {
    if (!listedGroup) {
      // Se mira la que hay abierta de verdad: puede acabar de abrirse en este mismo render.
      if (listKnown)
        setSelectedGroupForMembers((prev) =>
          prev && groups.some((group) => group.id === prev.id) ? prev : null,
        );
      return;
    }
    setSelectedGroupForMembers((prev) =>
      prev && prev.id === listedGroup.id
        ? { ...listedGroup, name: prev.name, rules: prev.rules }
        : prev,
    );
  }, [listedGroup, listKnown, groups]);

  // Al salir de una liga (o borrarla) su tarjeta se va con el foco dentro: pasa al título.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const shownGroups = useRef(groups.length);
  useEffect(() => {
    const gone = groups.length < shownGroups.current;
    if (gone && selectedGroupForMembers) return;
    shownGroups.current = groups.length;
    if (gone && document.activeElement === document.body)
      titleRef.current?.focus({ preventScroll: true });
  }, [groups.length, selectedGroupForMembers]);

  // Al volver a la portada, la gestión se cierra antes de navegar.
  const [leaving, setLeaving] = useState(false);
  const manageId = leaving ? null : searchParams.get('gestionar');
  const managedId = selectedCustomCompetition ? String(selectedCustomCompetition.id) : manageId;
  const competitionToManage = groups.find(
    (group) => group.customCompetition && String(group.id) === managedId,
  );
  const managing = Boolean(competitionToManage && isGroupAdmin(competitionToManage));
  const wasManaging = useRef(false);
  const managedName = competitionToManage?.name;
  useEffect(() => {
    // Otro administrador le ha quitado el permiso: la gestión se cierra sola y hay que decirlo.
    if (wasManaging.current && !managing && managedName && userId) {
      toast(`Ya no administras ${managedName}`, { id: 'league-removed' });
      setSelectedCustomCompetition(null);
      dropParams('gestionar', 'desde');
    }
    wasManaging.current = managing;
  }, [managing, managedName, userId, dropParams]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowJoinModal(false);
        // El modal de administración gestiona su propio Escape para proteger cambios sin guardar.
        setSelectedGroupForRules(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const signInWithGoogle = useGoogleSignIn();
  const appleSignIn = useAppleSignIn();
  const pendingCode = safeLocal.getItem('pendingJoinCode');
  usePasskeyAutoSignIn(!userName && !pendingCode);
  if (pendingCode) return <Navigate to={`/join/${encodeURIComponent(pendingCode)}`} replace />;

  if (isAuthenticated && !userName) return <AccountUnavailable />;

  if (!userName) {
    return (
      <div className="join-auth-screen paper-panel album-sheet text-center p-6">
        <AuthPanel
          intent="login"
          lede="Para crear una liga o unirte a la de tus amigos."
          onGoogleSuccess={signInWithGoogle}
          onApple={appleSignIn}
          shape="rectangular"
        />
      </div>
    );
  }

  return (
    <section className="view-section active">
      {/* Título a la izquierda y las dos acciones a la derecha; en el móvil, las dos a medias, a todo el ancho. */}
      <div className="flex justify-between items-center flex-wrap gap-3.5 mb-6 pb-4 max-w-240 mx-auto border-b border-b-[var(--border-color)]">
        <h1
          ref={titleRef}
          tabIndex={-1}
          className="poster-title m-0 text-[1.5rem] leading-none outline-none"
        >
          Mis ligas
        </h1>
        {/* Sin ligas, las dos acciones ya están en la tarjeta de abajo. */}
        {!empty && (
          <div className="grid grid-cols-2 gap-2.5 w-full sm:flex sm:w-auto">
            <button
              type="button"
              onClick={() => setShowJoinModal((prev) => !prev)}
              aria-expanded={showJoinModal}
              className="glass-btn py-2 px-4 text-[0.875rem] font-bold rounded-[10px] cursor-pointer min-h-11"
            >
              Unirse con código
            </button>
            <Link
              to="/crear-liga"
              className="glass-btn primary-btn py-2 px-4.5 text-[0.875rem] font-extrabold rounded-[10px] inline-flex items-center justify-center min-h-11"
            >
              Crear liga
            </Link>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="paper-panel album-sheet border border-[var(--miss)] text-[var(--miss)] p-[15px] rounded-[4px] mb-5 text-center"
        >
          {error}
        </div>
      )}

      {showJoinModal && (
        <JoinGroupPanel
          joinCode={joinCode}
          setJoinCode={(code) => {
            setJoinCode(code);
            clearJoinError();
          }}
          handleJoin={handleJoin}
          setShowJoinModal={setShowJoinModal}
          invalid={joinFailed}
        />
      )}

      {groupsError && (
        <div className="paper-panel album-sheet mb-5">
          <LoadError message={groupsError} onRetry={retryGroups} />
        </div>
      )}

      {competitionToManage && managing && (
        <CustomCompetitionEditor
          group={competitionToManage}
          onClose={() => {
            setSelectedCustomCompetition(null);
            if (!manageId) return;
            if (searchParams.get('desde') === 'inicio') {
              setLeaving(true);
              leaveToPrevious();
            } else dropParams('gestionar', 'desde');
          }}
        />
      )}

      {loading && !online ? (
        <PaperLoading label="Cargando tus ligas" />
      ) : loading ? (
        // Esqueleto con la forma de las tarjetas de liga (O5).
        <div
          role="status"
          aria-busy="true"
          className="grid gap-2.5 md:grid-cols-2 max-w-240 mx-auto"
        >
          <span className="sr-only">Cargando tus ligas</span>
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              aria-hidden="true"
              className="paper-panel flex items-center gap-3 p-3.5 min-h-24"
            >
              <span className="skeleton w-14 h-14 shrink-0 rounded-full" />
              <span className="flex flex-col gap-2 flex-1">
                <span className="skeleton h-4 w-3/5" />
                <span className="skeleton h-3 w-2/5" />
                <span className="skeleton h-3 w-4/5" />
              </span>
            </div>
          ))}
        </div>
      ) : groupsError && groups.length === 0 ? null : empty && showJoinModal ? null : empty ? (
        <div className="content-in paper-panel album-sheet text-center pt-7 pb-12 px-6 max-w-140 mt-5 mb-10 mx-auto">
          <EmptyIllustration kind="league" />
          <h3 className="poster-title mt-0 mb-5 mx-0 text-[1.5rem]">Aún no tienes liga</h3>
          <div className="flex gap-3 justify-center flex-wrap">
            <Link
              to="/crear-liga"
              className="glass-btn primary-btn py-[11px] px-5.5 font-extrabold text-[0.9375rem] inline-flex items-center min-h-11"
            >
              Crear mi primera liga
            </Link>
            <button
              type="button"
              onClick={() => setShowJoinModal(true)}
              className="glass-btn py-[11px] px-5 font-bold text-[0.9375rem]"
            >
              Unirse con código
            </button>
          </div>
        </div>
      ) : (
        <ul
          ref={listRef}
          className="content-in grid items-start gap-2.5 md:grid-cols-2 max-w-240 mx-auto my-0 p-0 list-none"
        >
          {orderedGroups.map((group) => {
            const isSelected = Boolean(activeGroupId) && activeGroupId === group.id.toString();
            const isCreator = String(group.adminUserId) === String(userId);
            return (
              <GroupCard
                key={group.id}
                group={group}
                summary={
                  group.kind === 'POKER' || group.kind === 'TOURNAMENT' || isScoreboardLeague(group)
                    ? undefined
                    : summaries.get(group.id)
                }
                waiting={
                  isScoreboardLeague(group)
                    ? trackers.isLoading
                    : group.kind !== 'TOURNAMENT' && summariesLoading
                }
                detail={
                  isScoreboardLeague(group)
                    ? trackerDetail(group.id)
                    : group.kind === 'POKER'
                      ? pokerDetail(summaries.get(group.id))
                      : undefined
                }
                isSelected={isSelected}
                isCreator={isCreator}
                canAdminister={isGroupAdmin(group)}
                handleEnterGroup={handleEnterGroup}
                handleRepeatGroup={handleRepeatGroup}
                handleLeaveGroup={handleLeaveGroup}
                handleCopyCode={handleCopyCode}
                handleCopyLink={handleCopyLink}
                handleShareWhatsApp={handleShareWhatsApp}
                setSelectedGroupForMembers={setSelectedGroupForMembers}
                setSelectedGroupForRules={setSelectedGroupForRules}
                setSelectedCustomCompetition={setSelectedCustomCompetition}
              />
            );
          })}
        </ul>
      )}

      {selectedGroupForMembers && (
        <GroupMembersModal
          key={selectedGroupForMembers.id}
          groupId={selectedGroupForMembers.id}
          groupName={selectedGroupForMembers.name}
          isTournament={selectedGroupForMembers.kind === 'TOURNAMENT'}
          // Expulsar a alguien cambia el código: manda el de la lista, que se vuelve a pedir.
          currentJoinCode={listedGroup?.joinCode ?? selectedGroupForMembers.joinCode}
          initialRules={selectedGroupForMembers.rules || ''}
          imageUrl={selectedGroupForMembers.imageUrl || null}
          onUploadImage={async (blob) => {
            const url = await handleUploadGroupImage(selectedGroupForMembers.id, blob);
            patchOpenGroup({ imageUrl: url });
          }}
          onRemoveImage={async () => {
            await handleRemoveGroupImage(selectedGroupForMembers.id);
            patchOpenGroup({ imageUrl: null });
          }}
          isAdmin={isGroupAdmin(selectedGroupForMembers)}
          leagueKind={selectedGroupForMembers.kind}
          creatorUserId={selectedGroupForMembers.adminUserId}
          lockSection={
            <>
              {hasLeagueLockSetting(selectedGroupForMembers) && (
                <LeagueLockSection group={selectedGroupForMembers} />
              )}
              {isGroupAdmin(selectedGroupForMembers) &&
                hasMatchSelection(selectedGroupForMembers) && (
                  <LeagueMatchesSection group={selectedGroupForMembers} />
                )}
            </>
          }
          currentUserId={userId}
          onClose={() => {
            setSelectedGroupForMembers(null);
            if (openedFromHome === selectedGroupForMembers.id) leaveToPrevious();
          }}
          onCodeRegenerated={(newCode) => {
            patchOpenGroup({ joinCode: newCode });
          }}
          entryFee={
            selectedGroupForMembers.publicLeague || selectedGroupForMembers.kind === 'TOURNAMENT'
              ? undefined
              : Boolean(selectedGroupForMembers.entryFee)
          }
          roundPayments={selectedGroupForMembers.roundPayments}
          entryFeeNote={selectedGroupForMembers.entryFeeNote ?? ''}
          onEntryFeeNoteChanged={(entryFeeNote) => {
            patchOpenGroup({ entryFeeNote });
          }}
          onEntryFeeChanged={(entryFee) => {
            patchOpenGroup({ entryFee });
          }}
          onSaveSettings={async (changes) => {
            const ok = await handleSaveGroupConfig(
              selectedGroupForMembers.id,
              changes.name,
              changes.rules,
            );
            if (ok) {
              patchOpenGroup(changes);
            }
            return ok;
          }}
          onDelete={async () => {
            const ok = await handleDeleteGroup(
              selectedGroupForMembers.id,
              selectedGroupForMembers.name,
              { skipConfirm: true },
            );
            if (ok)
              setSelectedGroupForMembers((prev) =>
                prev?.id === selectedGroupForMembers.id ? null : prev,
              );
            return ok;
          }}
        />
      )}

      {selectedGroupForRules && (
        <LeagueRulesModal
          group={selectedGroupForRules}
          onClose={() => setSelectedGroupForRules(null)}
        />
      )}
    </section>
  );
}
