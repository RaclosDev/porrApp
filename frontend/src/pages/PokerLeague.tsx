import LoadError from '../components/LoadError';
import { useEffect, useRef, useState } from 'react';
import { Crown } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import LeagueHero from '../components/league/LeagueHero';
import PaperLoading from '../components/PaperLoading';
import SupportDialog from '../components/SupportDialog';
import LeagueUnavailable from '../components/LeagueUnavailable';
import PokerRegistration from '../components/poker/PokerRegistration';
import PokerSettingsForm from '../components/poker/PokerSettingsForm';
import { savedPlaces } from '../components/poker/pokerPlace';
import PokerLive from '../components/poker/PokerLive';
import PokerLateEntry from '../components/poker/PokerLateEntry';
import PokerHome from '../components/poker/PokerHome';
import PokerInviteDialog from '../components/poker/PokerInviteDialog';
import PokerTournamentInviteDialog from '../components/poker/PokerTournamentInviteDialog';
import ParticipantsPill from '../components/league/ParticipantsPill';
import PokerPlayersDialog from '../components/poker/PokerPlayersDialog';
import PokerPlanDialog from '../components/poker/PokerPlanDialog';
import { pokerPlan } from '../components/poker/pokerPlans';
import { leaveDraft } from '../components/poker/leaveDraft';
import PokerSessionTabs, { pokerTableLink } from '../components/poker/PokerSessionTabs';
import { lastWinnerIds } from '../components/poker/PokerBadges';
import { RosterFaces } from '../components/RosterFaces';
import { PokerProfiles } from '../components/poker/PokerPlayerCard';
import { PokerHistory, PokerStatistics } from '../components/poker/PokerHistory';
import PokerHallOfFame from '../components/poker/PokerHallOfFame';
import { defaultSettings, lastClosedSession, maxEntries } from '../components/poker/pokerFormat';
import { todayIso } from '../utils/format';
import { pokerRoutes, type PokerSection } from '../components/poker/pokerRoutes';
import PokerFreeTable from '../components/poker/PokerFreeTable';
import PokerLastResult from '../components/poker/live/PokerLastResult';
import {
  draftKeyOf,
  loadOpening,
  saveOpening,
  type Opening,
} from '../components/poker/settings/draftStorage';
import {
  saveOpenedResult,
  saveOpenedSession,
  SaidInForm,
  type EditOutcome,
} from '../components/poker/settings/saveOpenedSession';
import { warmCrupier3d } from '../components/poker/crupier/Crupier3D';
import PokerLivePlayers from '../components/poker/PokerLivePlayers';
import PokerEditLog from '../components/poker/PokerEditLog';
import PokerEditMode from '../components/poker/PokerEditMode';
import {
  claimPokerPlayer,
  deletePokerResult,
  PLAYER_MARKS,
  pokerCommand,
  reopenPokerSession,
  savePokerSession,
  seenOf,
  setPokerAttendance,
  type PokerAction,
  type PokerCommandExtra,
  type PokerLeagueData,
  type PokerSession,
} from '../services/endpoints/poker';
import { pokerHistoryQuery, pokerLeagueQuery } from '../services/leagueScreenQueries';
import { queryKeys } from '../services/queryKeys';
import { applyOptimistic, type OptimisticChange } from '../services/optimistic';
import {
  openSessions,
  withAttendance,
  withMark,
  type PokerPreview,
} from '../components/poker/pokerOptimistic';
import { clearFinish } from '../components/poker/live/finishDraft';
import { usePokerQueue } from '../components/poker/usePokerQueue';
import { useCloseWhen } from '../hooks/useCloseWhen';
import { useLivePollInterval } from '../services/socketStatus';
import { errorMessage } from '../utils/errors';
import { keep, kept } from '../utils/keptRound';
import { dismissUndoToasts } from '../utils/undoToast';
import { discardUnsavedChanges } from '../utils/unsavedChanges';
import '../styles/poker.css';

/** El último torneo cerrado, si sigue dentro de las 24 horas en que se puede reabrir. */
const REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000;
function lastClosed(history: PokerSession[] | undefined, now: number): PokerSession | null {
  const last = lastClosedSession(history);
  return last?.closedAt != null && now - last.closedAt <= REOPEN_WINDOW_MS ? last : null;
}

export default function PokerLeague({
  leagueId,
  view,
}: {
  leagueId: string;
  view: 'home' | PokerSection;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  // El crupier 3D tarda en llegar la primera vez: se pide al entrar en la liga, esté en la pestaña que esté.
  useEffect(warmCrupier3d, []);
  // Invitar a la liga (true) o a un torneo concreto.
  const [invite, setInvite] = useState<boolean | PokerSession>(false);
  const [showPlayers, setShowPlayers] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSession = searchParams.get('torneo');
  // Quien llega con el enlace de un torneo: se le pregunta si se apunta antes de hacerlo.
  const invitedTo = searchParams.get('invitacion') === '1' ? requestedSession : null;
  // Desde Inicio, «Programar otro torneo» llega a la mesa con el formulario ya abierto.
  // Al editar se guarda qué torneo era y cómo estaba: si desaparece o empieza, no se pasa a otro.
  const [form, setForm] = useState<'new' | PokerSession | null>(() =>
    searchParams.get('nuevo') === '1' ? 'new' : null,
  );
  /** El torneo nuevo que ya se ha mandado: el mismo mientras se reintente ese formulario. */
  const opening = useRef<Opening | null>(null);
  const editingId = form !== null && form !== 'new' ? form.id : null;
  /**
   * Tras cerrar un torneo, ventana de propina para el crupier (apoyar el proyecto). Llega en el
   * estado de la navegación porque el historial monta la página de nuevo.
   */
  const [showTip, setShowTip] = useState(
    () => (location.state as { pokerTip?: number } | null)?.pokerTip,
  );
  const closeTip = () => setShowTip(undefined);
  // La propina se ofrece una vez: sin esto, recargar la página la volvería a abrir.
  useEffect(() => {
    if (showTip) navigate(location.pathname, { replace: true, state: null });
  }, [showTip, navigate, location.pathname]);
  const key = queryKeys.poker(leagueId);
  const historyKey = queryKeys.pokerHistory(leagueId);
  /** El que ya se ve en la mesa sigue ahí mientras esté abierto, aunque otro pase por delante. */
  const [seen, setSeen] = useState(() => ({
    id: kept('pokerTable', leagueId),
    visit: location.key,
  }));
  /** Con varios torneos abiertos, el elegido en la dirección; si no, el primero (en juego o el más próximo). */
  const pick = (data: PokerLeagueData | undefined) => {
    const open = openSessions(data);
    const byId = (wanted: string | null) => open.find(({ id }) => String(id) === wanted);
    const same = seen.visit === location.key ? byId(seen.id) : undefined;
    return same ?? byId(requestedSession) ?? open[0] ?? null;
  };
  // Los cambios de otros dispositivos llegan por el WebSocket (aviso POKER_UPDATED); el sondeo solo
  // queda de reserva, lento con el canal abierto y más seguido si se cae.
  const pollInterval = useLivePollInterval();
  const query = useQuery({
    ...pokerLeagueQuery(leagueId),
    refetchInterval: pollInterval,
  });
  const current = pick(query.data);
  const shownId = current === null ? null : String(current.id);
  useEffect(() => {
    if (view !== 'table' || shownId === null) return;
    setSeen({ id: shownId, visit: location.key });
    keep('pokerTable', leagueId, shownId);
  }, [view, shownId, leagueId, location.key]);
  // El torneo que se estaba mirando y que alguien acaba de cerrar: la mesa dice quién lo ha ganado.
  const [finishedId, setFinishedId] = useState<number | null>(null);
  const watching = useRef<number | null>(null);
  useEffect(() => {
    if (view !== 'table' || !query.data) return;
    const open = openSessions(query.data);
    if (watching.current !== null && !open.some(({ id }) => id === watching.current)) {
      setFinishedId(watching.current);
      clearFinish(watching.current);
      void client.invalidateQueries({ queryKey: queryKeys.pokerHistory(leagueId) });
    }
    watching.current = current?.startedAt != null ? current.id : null;
  }, [view, query.data, current, client, leagueId]);
  const editedGone =
    editingId !== null &&
    query.data !== undefined &&
    !openSessions(query.data).some(({ id }) => id === editingId);
  useCloseWhen(editedGone, 'Ese torneo ya no está abierto', () => setForm(null));
  // Con el formulario abierto le han quitado el papel de organizador: se dice, no desaparece sin más.
  const [organized, setOrganized] = useState(false);
  const preparing = form !== null && query.data?.owner === true;
  const removed = form !== null && organized && query.data?.owner === false;
  useEffect(() => {
    if (preparing) setOrganized(true);
  }, [preparing]);
  useCloseWhen(removed, 'Ya no organizas los torneos de esta liga', () => {
    setForm(null);
    if (searchParams.has('nuevo')) navigate(location.pathname, { replace: true });
  });
  const history = useQuery({
    ...pokerHistoryQuery(leagueId),
    // Fuera de la mesa, o con el formulario nuevo abierto, no depende de la liga: se pide a la vez.
    // En la mesa solo hace falta con un torneo empezado o sin ninguno (para decir quién ganó el último), y
    // eso se sabe cuando llega la liga.
    enabled:
      view !== 'table' ||
      form === 'new' ||
      finishedId !== null ||
      (query.data !== undefined && current?.startedAt !== null),
    refetchInterval: view === 'table' ? false : pollInterval,
  });
  /** El cambio que se está mandando, con lo que conteste (null si falla): las marcas esperan detrás. */
  const sending = useRef<Promise<PokerLeagueData | null> | null>(null);
  function keepAnswer(data: PokerLeagueData, painted = data) {
    const previous = client.getQueryData<PokerLeagueData>(key);
    client.setQueryData(key, painted);
    // Un torneo que desaparece de los abiertos se ha cerrado (o cancelado): refresca el histórico.
    const open = new Set(openSessions(data).map((session) => session.id));
    if (openSessions(previous).some((session) => !open.has(session.id))) {
      void client.invalidateQueries({ queryKey: historyKey });
    }
  }
  const marks = usePokerQueue(key, keepAnswer);
  const mutation = useMutation<
    PokerLeagueData,
    Error,
    { request: () => Promise<PokerLeagueData>; preview?: PokerPreview },
    OptimisticChange | undefined
  >({
    mutationFn: ({ request }) => request(),
    // Sin red falla y lo dice: en pausa, la marca saldría sola más tarde sin que nadie lo supiera.
    networkMode: 'always',
    // Con `preview`, la pantalla muestra ya lo que el cambio va a dejar y, si el servidor lo rechaza,
    // vuelve a como estaba; sin él, solo se cancela lo que haya en vuelo y se espera al servidor.
    onMutate: async ({ preview }) => {
      if (preview)
        return applyOptimistic<PokerLeagueData>(client, { queryKey: key, update: preview });
      await client.cancelQueries({ queryKey: key, exact: true });
      return undefined;
    },
    onSuccess: (data, _variables, change) => {
      keepAnswer(data);
      change?.release();
    },
    onError: (reason, _variables, change) => {
      if (!(reason instanceof SaidInForm)) {
        toast.error(errorMessage(reason, 'No se pudo guardar el cambio.'));
      }
      if (change) change.rollback();
      else void client.invalidateQueries({ queryKey: key, exact: true });
    },
  });

  const historyMutation = useMutation({
    mutationFn: (request: () => Promise<PokerSession[]>) => request(),
    networkMode: 'always',
    onSuccess: (data) => client.setQueryData(historyKey, data),
    onError: (reason) => {
      toast.error(errorMessage(reason, 'No se pudo cambiar el histórico.'));
      void client.invalidateQueries({ queryKey: historyKey });
    },
  });

  const changingHistory = useRef(false);
  async function changeHistory(request: () => Promise<PokerSession[]>) {
    if (changingHistory.current) return false;
    changingHistory.current = true;
    try {
      await historyMutation.mutateAsync(request);
      return true;
    } catch {
      return false;
    } finally {
      changingHistory.current = false;
    }
  }

  const invitedSession = invitedTo
    ? (openSessions(query.data).find((session) => String(session.id) === invitedTo) ?? null)
    : null;
  const invitedAttending = Boolean(
    invitedSession?.entries.some((entry) => entry.playerId === query.data?.myPlayerId),
  );
  const closeInvitation = () =>
    setSearchParams(
      (params) => {
        params.delete('invitacion');
        return params;
      },
      { replace: true },
    );
  // Si ya no hace falta preguntar (torneo cerrado o ya apuntado), se dice y se sigue en inicio.
  const pendingInvitation = Boolean(invitedTo && query.data);
  const invitationAnswer = !pendingInvitation
    ? null
    : !invitedSession
      ? 'closed'
      : invitedAttending
        ? 'attending'
        : query.data?.myPlayerId == null
          ? 'spectator'
          : null;
  // Apuntarse desde la propia invitación ya avisa al guardarse: no hace falta decir que ya lo estaba.
  const accepting = useRef(false);
  useEffect(() => {
    if (!invitationAnswer || accepting.current) return;
    if (invitationAnswer === 'closed') toast.error('Ese torneo ya no está abierto');
    if (invitationAnswer === 'attending') toast.success('Ya estás apuntado a este torneo');
    closeInvitation();
    // closeInvitation cambia en cada render; basta con reaccionar a la respuesta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitationAnswer]);

  if (query.isPending) return <PaperLoading label="Cargando la liga de póker" />;
  if (!query.data) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  /** El último torneo creado entre los cerrados: de él parte el formato de uno nuevo. */
  const lastPlayed = history.data?.reduce<PokerSession | undefined>(
    (latest, session) => (!latest || session.id > latest.id ? session : latest),
    undefined,
  );
  const league = query.data;
  const upcoming = openSessions(league);
  const busy = mutation.isPending || marks.pending;
  // Si se reabre, deja de estar terminado aunque el histórico guardado aún lo enseñe.
  const reopened = upcoming.some(({ id }) => id === finishedId);
  const finished = reopened ? null : (history.data?.find(({ id }) => id === finishedId) ?? null);
  const lastResult = finished ?? lastClosed(history.data, league.serverNow);
  const prepare = league.owner ? (
    <button
      type="button"
      className={`glass-btn primary-btn${lastResult ? '' : ' poker-empty-cta'}`}
      onClick={() => {
        setForm('new');
        // En la dirección, para que recargar a medias vuelva al formulario y no a la mesa libre.
        setSearchParams({ nuevo: '1' }, { replace: true });
      }}
    >
      Preparar torneo
    </button>
  ) : null;

  async function change(request: () => Promise<PokerLeagueData>, preview?: PokerPreview) {
    // `busy` solo cambia al repintar: un segundo toque en el mismo instante tampoco envía nada.
    if (busy || sending.current || marks.isRunning()) return false;
    sending.current = mutation.mutateAsync({ request, preview }).catch(() => null);
    const saved = await sending.current;
    sending.current = null;
    return saved !== null;
  }

  /** Lo que se apunta de un jugador no espera a que conteste lo anterior: va a la fila. */
  function markPlayer(
    session: PokerSession,
    action: PokerAction,
    playerId: number,
    extra?: PokerCommandExtra,
    preview?: PokerPreview,
  ) {
    const seen = extra?.seen ?? seenOf(session, action, playerId);
    const sent = seen ? { ...extra, seen } : extra;
    return marks.add(
      {
        id: JSON.stringify([session.id, action, playerId, sent]),
        name: session.entries.find((entry) => entry.playerId === playerId)?.name ?? '',
        send: (answered) =>
          pokerCommand(
            league.id,
            openSessions(answered).find(({ id }) => id === session.id) ?? session,
            action,
            playerId,
            sent,
          ),
        preview:
          preview ?? ((data) => (seen ? withMark(session.id, playerId, action, seen)(data) : data)),
      },
      sending.current,
    );
  }

  /** Las casillas de «Jugadores» van a la misma fila que las marcas de la mesa. */
  const attend = (session: PokerSession, playerId: number, attending: boolean) =>
    marks.add(
      {
        id: JSON.stringify([session.id, 'attendance', playerId, attending]),
        name: league.players.find(({ id }) => id === playerId)?.name ?? '',
        send: () => setPokerAttendance(league.id, session.id, attending, playerId),
        preview: withAttendance(session.id, playerId, attending),
      },
      sending.current,
    );

  return (
    <RosterFaces players={league.players}>
      <PokerProfiles sessions={history.data} players={league.players}>
        <SupportDialog
          variant="tip"
          open={showTip !== undefined}
          onClose={closeTip}
          leftoverCents={history.data?.find(({ id }) => id === showTip)?.leftoverCents}
        />
        <section className="poker">
          {view === 'home' ? (
            <>
              <LeagueHero fallbackName={league.name} invite={() => setInvite(true)}>
                <button
                  type="button"
                  className="home-hero-pill-btn"
                  aria-haspopup="dialog"
                  aria-label={`Plan ${pokerPlan(league.plan).label}: ver los límites y los planes`}
                  onClick={() => setShowPlan(true)}
                >
                  <span className="home-hero-pill is-plan">
                    <Crown size={12} strokeWidth={2.5} aria-hidden="true" />
                    Plan {pokerPlan(league.plan).label}
                  </span>
                </button>
                {league.players.length > 0 && (
                  <ParticipantsPill
                    count={league.players.length}
                    noun={['jugador', 'jugadores']}
                    onOpen={() => setShowPlayers(true)}
                  />
                )}
              </LeagueHero>
              {showPlan && (
                <PokerPlanDialog
                  plan={league.plan}
                  leagueName={league.name}
                  onClose={() => setShowPlan(false)}
                />
              )}
              {showPlayers && (
                <PokerPlayersDialog
                  players={league.players}
                  leagueName={league.name}
                  onClose={() => setShowPlayers(false)}
                />
              )}
              {invitedSession && !invitationAnswer && (
                <PokerTournamentInviteDialog
                  session={invitedSession}
                  capacity={maxEntries(league)}
                  busy={busy}
                  onAttend={() => {
                    accepting.current = true;
                    void change(
                      () => setPokerAttendance(league.id, invitedSession.id, true),
                      league.myPlayerId === null
                        ? undefined
                        : withAttendance(invitedSession.id, league.myPlayerId, true),
                    ).then((done) => {
                      accepting.current = done;
                      if (!done) return;
                      toast.success('Te has apuntado al torneo');
                      closeInvitation();
                    });
                  }}
                  onClose={closeInvitation}
                />
              )}
              {invite && (
                <PokerInviteDialog
                  league={league}
                  tournament={
                    typeof invite === 'object'
                      ? (upcoming.find(({ id }) => id === invite.id) ?? invite)
                      : undefined
                  }
                  onClose={() => setInvite(false)}
                />
              )}
              <PokerHome
                league={league}
                current={current}
                sessions={history.data}
                loading={history.isPending}
                busy={busy}
                onAttend={(session, attending) =>
                  void change(
                    () => setPokerAttendance(league.id, session.id, attending),
                    league.myPlayerId === null
                      ? undefined
                      : withAttendance(session.id, league.myPlayerId, attending),
                  )
                }
                onClaim={(playerId) =>
                  void change(() => claimPokerPlayer(league.id, playerId)).then((saved) => {
                    // El histórico puede traer ya otro jugador en su sitio.
                    if (saved) void client.invalidateQueries({ queryKey: historyKey });
                  })
                }
                onRetry={() => void history.refetch()}
                onInvite={() => setInvite(true)}
                onInviteTournament={setInvite}
              />
            </>
          ) : (
            <h1 className="sr-only">{pokerRoutes[view].label}</h1>
          )}
          {view === 'table' && (
            <>
              {form === null && (
                <PokerSessionTabs
                  sessions={upcoming}
                  selectedId={current?.id}
                  myPlayerId={league.myPlayerId}
                  className="mt-2.5 mb-3"
                />
              )}
              {form === null && current && finished && (
                <PokerLastResult session={finished} free={false} />
              )}
              {league.owner && form !== null ? (
                form === 'new' && history.isPending ? (
                  <PaperLoading label="Cargando la configuración" />
                ) : form === 'new' && history.isError ? (
                  <section className="paper-panel album-sheet poker-panel">
                    <LoadError
                      message="No se pudo cargar la configuración del último torneo."
                      onRetry={history.refetch}
                    />
                  </section>
                ) : (
                  (() => {
                    const edited =
                      form === 'new' ? null : (upcoming.find(({ id }) => id === form.id) ?? form);
                    // Si empieza mientras se edita, el formulario sigue como se abrió, con lo escrito.
                    const inPlay = form !== 'new' && form.startedAt !== null;
                    const editMode = inPlay && league.editor === true;
                    const settingsForm = (
                      <PokerSettingsForm
                        key={edited?.id}
                        editing={edited !== null}
                        draftKey={
                          form === 'new' ? draftKeyOf(league.id, league.myPlayerId) : undefined
                        }
                        inPlay={editMode}
                        live={
                          inPlay && edited && !editMode ? (
                            <PokerLivePlayers
                              league={league}
                              session={edited}
                              busy={busy}
                              change={change}
                            />
                          ) : undefined
                        }
                        date={edited?.date ?? todayIso()}
                        place={edited?.place}
                        time={edited?.time}
                        places={savedPlaces([...upcoming, ...(history.data ?? [])])}
                        templates={form === 'new' ? history.data : undefined}
                        settings={edited?.settings ?? lastPlayed?.settings ?? defaultSettings}
                        busy={busy}
                        onCancel={() => {
                          opening.current = null;
                          setForm(null);
                          if (searchParams.has('nuevo'))
                            navigate(location.pathname, { replace: true });
                        }}
                        onSave={async (date, settings, place, time, opened) => {
                          let failure = '';
                          const saying = (request: () => Promise<PokerLeagueData>) => async () => {
                            try {
                              return await request();
                            } catch (reason) {
                              failure = errorMessage(reason, 'No se pudo guardar el cambio.');
                              throw new SaidInForm(failure);
                            }
                          };
                          if (edited && opened) {
                            const outcome: EditOutcome = {};
                            const saved = await change(
                              saying(() =>
                                saveOpenedSession(client, league.id, edited.id, outcome, {
                                  opened,
                                  date,
                                  settings,
                                  place,
                                  time,
                                }),
                              ),
                            );
                            if (saved && !outcome.gone) setForm(null);
                            return outcome.clash ?? (saved || failure);
                          }
                          const draftKey = draftKeyOf(league.id, league.myPlayerId);
                          const sent = (opening.current ??= loadOpening(draftKey, location.key) ?? {
                            visit: location.key,
                            key: crypto.randomUUID(),
                            before: upcoming.map((session) => session.id),
                            sent: [],
                          });
                          const content = JSON.stringify([date, settings, place, time]);
                          if (!sent.sent.includes(content)) sent.sent.push(content);
                          saveOpening(draftKey, sent);
                          let answer: PokerLeagueData | undefined;
                          const saved = await change(
                            saying(async () => {
                              answer = await savePokerSession(
                                league.id,
                                date,
                                settings,
                                undefined,
                                place,
                                time,
                                sent.key,
                              );
                              return answer;
                            }),
                          );
                          if (saved) {
                            opening.current = null;
                            setForm(null);
                            // Tras programar otro, la mesa pasa a mostrar el nuevo.
                            const created = openSessions(answer).find(({ id }) =>
                              // Sin `openedId` (servidor de antes), el primero que no estaba.
                              answer?.openedId ? id === answer.openedId : !sent.before.includes(id),
                            );
                            // Con alguien ya apuntado, el servidor no cambia el torneo por el del reintento.
                            if (created && created.revision > 0 && sent.sent.length > 1) {
                              toast.error(
                                'El torneo ya estaba abierto: revisa si tiene tus últimos cambios.',
                              );
                            }
                            navigate(
                              created
                                ? `${location.pathname}?torneo=${created.id}`
                                : location.pathname,
                              { replace: true },
                            );
                          }
                          return saved || failure;
                        }}
                      />
                    );
                    return editMode && edited ? (
                      <PokerEditMode
                        league={league}
                        session={edited}
                        busy={busy}
                        change={change}
                        edit={(action, playerId, extra, preview) =>
                          action === 'SET_EXTRAS' && playerId !== undefined
                            ? markPlayer(edited, action, playerId, extra, preview)
                            : change(
                                () => pokerCommand(league.id, edited, action, playerId, extra),
                                preview,
                              )
                        }
                        onClose={() => setForm(null)}
                        rules={settingsForm}
                      />
                    ) : (
                      settingsForm
                    );
                  })()
                )
              ) : current ? (
                current.startedAt === null ? (
                  <PokerRegistration
                    // Si este torneo desaparece, la lista abierta de jugadores no pasa a apuntar en otro.
                    key={current.id}
                    league={league}
                    session={current}
                    busy={busy}
                    change={change}
                    onAttend={(playerId, attending) => void attend(current, playerId, attending)}
                    onEdit={() => setForm(current)}
                  />
                ) : (
                  <>
                    <PokerLive
                      // Un torneo nuevo empieza con el estado limpio: sin borradores ni diálogos del anterior.
                      key={current.id}
                      leagueId={league.music ? league.id : undefined}
                      session={current}
                      owner={league.owner}
                      busy={busy}
                      serverNow={league.serverNow}
                      receivedAt={query.dataUpdatedAt}
                      lastWinnerIds={lastWinnerIds(history.data)}
                      onEdit={() => void leaveDraft(() => setForm(current))}
                      onCommand={async (action, playerId, extra) => {
                        if (PLAYER_MARKS.has(action) && playerId !== undefined) {
                          return markPlayer(current, action, playerId, extra);
                        }
                        const saved = await change(() => {
                          const latest = openSessions(client.getQueryData<PokerLeagueData>(key));
                          // El cierre lleva el reparto que se ha visto: si la mesa es otra, que no entre.
                          const session =
                            (action !== 'CLOSE' && latest.find(({ id }) => id === current.id)) ||
                            current;
                          return pokerCommand(league.id, session, action, playerId, extra);
                        });
                        if (saved && action === 'CLOSE') {
                          // Un reparto a medio cambiar ya no vale: que no pregunte al salir.
                          discardUnsavedChanges();
                          navigate(pokerRoutes.history.to, { state: { pokerTip: current.id } });
                        }
                        return saved;
                      }}
                    >
                      <PokerLateEntry
                        league={league}
                        session={current}
                        busy={busy}
                        change={change}
                      />
                    </PokerLive>
                    {current.edits && current.edits.length > 0 && (
                      <details className="paper-panel poker-edit-details">
                        <summary>Cambios del organizador · {current.edits.length}</summary>
                        <PokerEditLog edits={current.edits} heading="Registro de cambios" />
                      </details>
                    )}
                  </>
                )
              ) : lastResult ? (
                <PokerLastResult session={lastResult} free>
                  {prepare}
                </PokerLastResult>
              ) : (
                <PokerFreeTable heading="Próximo torneo">
                  {prepare ?? (
                    <p className="poker-empty-text">
                      El organizador abrirá aquí las inscripciones.
                    </p>
                  )}
                </PokerFreeTable>
              )}
            </>
          )}
          {(view === 'history' || view === 'statistics' || view === 'hallOfFame') &&
            (history.isPending ? (
              <PaperLoading label="Cargando los resultados" />
            ) : history.isError && !history.data ? (
              <section className="paper-panel album-sheet poker-panel">
                <LoadError
                  message="No se pudieron cargar los resultados."
                  onRetry={history.refetch}
                />
              </section>
            ) : view === 'history' ? (
              <PokerHistory
                leagueId={leagueId}
                sessions={history.data ?? []}
                admin={league.admin}
                busy={historyMutation.isPending}
                onEdit={async (session, changes) => {
                  const outcome: EditOutcome = {};
                  const saved = await changeHistory(() =>
                    saveOpenedResult(league.id, session, outcome, changes),
                  );
                  // Si ya no está, la hoja la cierra el histórico, que lo dice.
                  return outcome.clash ?? (saved && !outcome.gone);
                }}
                onDelete={(session) =>
                  changeHistory(() => deletePokerResult(league.id, session.id))
                }
                reopenId={
                  league.editor ? (lastClosed(history.data, league.serverNow)?.id ?? null) : null
                }
                onReopen={async (session) => {
                  const reopened = await change(() => reopenPokerSession(league.id, session));
                  if (reopened) {
                    dismissUndoToasts();
                    void client.invalidateQueries({ queryKey: historyKey });
                    navigate(pokerTableLink(session));
                  }
                  return reopened;
                }}
              />
            ) : view === 'hallOfFame' ? (
              <PokerHallOfFame
                leagueId={leagueId}
                sessions={history.data ?? []}
                players={league.players}
              />
            ) : (
              <PokerStatistics
                leagueId={leagueId}
                sessions={history.data ?? []}
                players={league.players}
              />
            ))}
        </section>
      </PokerProfiles>
    </RosterFaces>
  );
}
