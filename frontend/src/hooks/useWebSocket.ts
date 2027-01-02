import { useEffect } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { Group, Match } from '../types/api';
import { leagueKeys } from '../services/leagueKeys';
import { queryKeys } from '../services/queryKeys';
import { getAuthToken } from '../services/api';
import { onAuthToken } from '../services/http';
import { DEMO } from '../demo/mode';
import { setSocketConnected } from '../services/socketStatus';
import { useAppStore } from '../store/useAppStore';

/** Consultas que cambian cuando cambia un resultado. */
const SCORE_DEPENDENT_KEYS = [
  queryKeys.radar(),
  queryKeys.tournamentStandings(),
  queryKeys.leaderboard(),
  queryKeys.leaderboardMatchdays(),
  queryKeys.matchdayFixtures(),
  queryKeys.matchFriendPredictions(),
  queryKeys.matchdayStats(),
  queryKeys.competitionStandings(),
  queryKeys.tournamentOfficialBracket(),
  queryKeys.predictionScore(),
  // Fórmula 1: los Grandes Premios se cargan en segundo plano y los resultados llegan con la sincronización.
  queryKeys.grandPrix(),
];

const DATA_DEPENDENT_KEYS = [
  ...SCORE_DEPENDENT_KEYS,
  queryKeys.predictions(),
  queryKeys.matches(),
  queryKeys.tournamentTopScorers(),
];

/**
 * Todo lo que otra persona o un aviso puede haber cambiado mientras el canal estaba cortado (un móvil dormido).
 * Solo se vuelve a pedir lo que está en pantalla. Una clave nueva va aquí o a la lista de excepciones de su prueba.
 */
const RECONNECT_KEYS = [
  ...DATA_DEPENDENT_KEYS,
  queryKeys.tournamentGroupOdds(),
  queryKeys.group(),
  queryKeys.groupMembers(),
  queryKeys.kickedMembers(),
  queryKeys.leagueScoring(),
  queryKeys.leaguePrizes(),
  queryKeys.myPredictions(),
  queryKeys.myGroups(),
  queryKeys.scorerPick(),
  queryKeys.trackers(),
  queryKeys.poker(),
  queryKeys.customMatches(),
  queryKeys.customTeams(),
  queryKeys.customLockState(),
  queryKeys.seasonStandings(),
  queryKeys.matchSelection(),
  queryKeys.predictionViewer(),
  queryKeys.formulaOneStandings(),
  queryKeys.grandPrixClassification(),
  ['organizedTournament'],
];

/** Consultas que cambian cuando avanza solo el minuto de juego. */
const CLOCK_KEYS = [queryKeys.matches(), queryKeys.radar()];

/**
 * Retraso aleatorio máximo antes de volver a pedir datos tras un aviso: reparte en el tiempo
 * las peticiones de todos los clientes conectados en vez de lanzarlas a la vez.
 */
export const INVALIDATION_JITTER_MS = 2000;
const INVALIDATION_BASE_DELAY_MS = 100;
/**
 * Cada predicción guardada en una liga avisa a todos sus miembros: con varios rellenando la jornada a la vez,
 * recargar a cada aviso agota el cupo de peticiones de quien solo mira. El primero, enseguida; luego, juntos.
 */
export const LEAGUE_RELOAD_EVERY_MS = 10_000;

const RECONNECT_BASE_MS = 3_000;
const RECONNECT_MAX_MS = 60_000;

const PING_MS = 10_000;
/** Latidos seguidos sin contestar para dar el canal por muerto. */
const MAX_UNANSWERED = 2;
/** Al volver a la app, lo que se espera a que el canal conteste. */
export const RESUME_CHECK_MS = 4_000;

/**
 * Espera antes del intento `attempt` (desde 0): se duplica hasta un minuto, con la mitad al azar para
 * que tras un despliegue no vuelvan todos los clientes a la vez.
 */
export const reconnectDelay = (attempt: number): number => {
  const ceiling = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt);
  return ceiling / 2 + Math.random() * (ceiling / 2);
};

const myLeague = (queryClient: QueryClient, leagueId: string | number) =>
  queryClient
    .getQueriesData<Group[]>({ queryKey: queryKeys.myGroups() })
    .flatMap(([, groups]) => (Array.isArray(groups) ? groups : []))
    .find((group) => String(group?.id) === String(leagueId));

/** Competiciones de las ligas que este cliente tiene cargadas: las suyas y la que esté viendo. */
const followedCompetitionIds = (queryClient: QueryClient) => {
  const ids = new Set<number>();
  const add = (group: Group | null | undefined) => {
    if (!group || typeof group !== 'object') return;
    if (group.competitionId != null) ids.add(Number(group.competitionId));
    group.competitions?.forEach((competition) => ids.add(Number(competition.id)));
  };
  queryClient.getQueriesData<Group[]>({ queryKey: queryKeys.myGroups() }).forEach(([, groups]) => {
    if (Array.isArray(groups)) groups.forEach(add);
  });
  queryClient.getQueriesData<Group>({ queryKey: queryKeys.group() }).forEach(([, group]) => {
    if (!Array.isArray(group)) add(group);
  });
  return ids;
};

/**
 * Competiciones de un aviso que este cliente no sigue en ninguna liga, o `null` si el aviso le toca.
 * Un aviso sin competiciones es general, y sin ligas cargadas no se puede saber: los dos se dan por propios.
 */
const foreignCompetitions = (queryClient: QueryClient, competitionIds: unknown) => {
  if (!Array.isArray(competitionIds) || competitionIds.length === 0) return null;
  const ids = competitionIds.map(Number);
  const followed = followedCompetitionIds(queryClient);
  if (followed.size === 0 || ids.some((id) => followed.has(id))) return null;
  return ids;
};

const invalidateAll = (queryClient: QueryClient, keys: readonly (readonly unknown[])[]) => {
  keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
};

export function useWebSocket(queryClient: QueryClient) {
  useEffect(() => {
    // La demo no tiene servidor: sus datos no cambian en directo.
    if (DEMO) return;
    const loc = window.location;
    const wsUrl = (loc.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + loc.host + '/api/ws';
    let ws: WebSocket | null = null;
    let wsPingInterval: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let invalidationTimer: ReturnType<typeof setTimeout> | null = null;
    const pendingInvalidations = new Map<string, readonly unknown[]>();
    let leagueTimer: ReturnType<typeof setTimeout> | null = null;
    let leagueReloadAt = 0;
    const changedLeagues = new Set<string | number>();
    let disconnected = false;
    let attempts = 0;
    let disposed = false;
    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    /** Latidos sin respuesta: cualquier mensaje del servidor los pone a cero. */
    let unanswered = 0;

    let sentToken: string | null | undefined;
    // Los avisos de una liga privada solo llegan a sus miembros: el servidor necesita saber quién está
    // conectado. Al arrancar, el canal se abre antes de recuperar la sesión: el token va en cuanto existe.
    const sendAuth = () => {
      const token = getAuthToken();
      if (ws?.readyState !== WebSocket.OPEN || token === sentToken) return;
      const late = sentToken === null;
      sentToken = token;
      ws.send(JSON.stringify({ type: 'AUTH', token }));
      // Lo que haya cambiado mientras el canal era anónimo no se avisó.
      if (late) invalidateAll(queryClient, [queryKeys.trackers(), queryKeys.poker()]);
    };
    onAuthToken(sendAuth);

    const ping = (socket: WebSocket) => {
      unanswered++;
      socket.send(JSON.stringify({ type: 'PING' }));
    };

    const queueInvalidations = (keys: readonly (readonly unknown[])[]) => {
      keys.forEach((key) => pendingInvalidations.set(JSON.stringify(key), key));
      if (invalidationTimer !== null) return;
      invalidationTimer = setTimeout(
        () => {
          invalidationTimer = null;
          invalidateAll(queryClient, [...pendingInvalidations.values()]);
          pendingInvalidations.clear();
        },
        INVALIDATION_BASE_DELAY_MS + Math.floor(Math.random() * INVALIDATION_JITTER_MS),
      );
    };

    const queueLeague = (leagueId: string | number) => {
      changedLeagues.add(leagueId);
      if (leagueTimer !== null) return;
      const wait = leagueReloadAt + LEAGUE_RELOAD_EVERY_MS - Date.now();
      leagueTimer = setTimeout(
        () => {
          leagueTimer = null;
          leagueReloadAt = Date.now();
          changedLeagues.forEach((id) =>
            invalidateAll(queryClient, leagueKeys(id, myLeague(queryClient, id))),
          );
          changedLeagues.clear();
        },
        Math.max(
          wait,
          INVALIDATION_BASE_DELAY_MS + Math.floor(Math.random() * INVALIDATION_JITTER_MS),
        ),
      );
    };

    const connectWebSocket = () => {
      reconnectTimer = null;
      if (disposed) return;
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.onopen = () => {
        if (disposed || socket !== ws) return;
        setSocketConnected(true);
        unanswered = 0;
        if (disconnected) {
          if (invalidationTimer !== null) clearTimeout(invalidationTimer);
          invalidationTimer = null;
          pendingInvalidations.clear();
          invalidateAll(queryClient, RECONNECT_KEYS);
          disconnected = false;
        }
        sentToken = undefined;
        sendAuth();
        wsPingInterval = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            if (unanswered >= MAX_UNANSWERED) {
              dropDead();
              return;
            }
            // Abrirse no basta: si se cortase al momento, volvería a insistir sin espera.
            attempts = 0;
            ping(socket);
          }
        }, PING_MS);
      };

      socket.onmessage = (event) => {
        if (disposed || socket !== ws) return;
        unanswered = 0;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'DATA_UPDATED') {
            // El resultado de una competición que no juega ninguna de mis ligas no cambia nada de
            // lo mío: solo se refrescan las vistas de esa competición, si alguna está en pantalla.
            const foreign = foreignCompetitions(queryClient, msg.competitionIds);
            queueInvalidations(
              foreign
                ? foreign.flatMap((id) => [
                    queryKeys.matches(id),
                    queryKeys.radar(id),
                    queryKeys.competitionStandings(id),
                  ])
                : DATA_DEPENDENT_KEYS,
            );
          } else if (msg.type === 'CLOCK_UPDATED') {
            const foreign = foreignCompetitions(queryClient, msg.competitionIds);
            queueInvalidations(
              foreign
                ? foreign.flatMap((id) => [queryKeys.matches(id), queryKeys.radar(id)])
                : CLOCK_KEYS,
            );
          } else if (msg.type === 'LEAGUE_UPDATED') {
            if (msg.leagueId != null) queueLeague(msg.leagueId);
          } else if (msg.type === 'LEAGUE_REMOVED') {
            // Sin ella en «Mis ligas», `useLeagueDataEffects` abre otra y olvida sus datos.
            if (String(msg.leagueId) === useAppStore.getState().activeGroupId) {
              // Con su nombre: cuando se lee, ya se ve otra liga.
              const name = myLeague(queryClient, msg.leagueId)?.name;
              toast(`Ya no estás en ${name ?? 'esta liga'}`, { id: 'league-removed' });
            }
            invalidateAll(queryClient, [queryKeys.myGroups()]);
          } else if (msg.type === 'TRACKER_UPDATED') {
            // En directo: sin el retraso aleatorio de los demás avisos, que reparte la carga de
            // miles de clientes; aquí avisa a un grupo pequeño y solo se recarga lo que esté en pantalla.
            invalidateAll(queryClient, [queryKeys.trackers()]);
          } else if (msg.type === 'POKER_UPDATED') {
            // Igual de directo: la liga, su mesa, su histórico (y con él las estadísticas) y su
            // cola de música cuelgan de la misma clave.
            if (msg.leagueId != null) invalidateAll(queryClient, [queryKeys.poker(msg.leagueId)]);
          } else if (msg.type === 'MATCH_SCORE_UPDATED') {
            if (msg.matchId) {
              queryClient.setQueriesData(
                { queryKey: queryKeys.matches() },
                (oldMatches: Match[] | undefined) => {
                  if (!Array.isArray(oldMatches)) return oldMatches;
                  return oldMatches.map((m) =>
                    m.id === msg.matchId
                      ? {
                          ...m,
                          homeScore: msg.homeScore,
                          awayScore: msg.awayScore,
                          home_score: msg.homeScore,
                          away_score: msg.awayScore,
                          finished: msg.status === 'FINISHED',
                          status: msg.status,
                        }
                      : m,
                  );
                },
              );
            }
            queueInvalidations(SCORE_DEPENDENT_KEYS);
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      socket.onclose = () => {
        if (disposed || socket !== ws) return;
        disconnected = true;
        setSocketConnected(false);
        if (wsPingInterval) clearInterval(wsPingInterval);
        reconnectTimer = setTimeout(connectWebSocket, reconnectDelay(attempts++));
      };
    };

    /**
     * Un móvil que se duerme o cambia de wifi a datos deja el canal «abierto» sin nadie al otro lado, y
     * el navegador puede tardar minutos en cerrarlo: mientras, los marcadores no se mueven. Se suelta y se abre otro.
     */
    const dropDead = () => {
      const dead = ws;
      if (!dead || disposed) return;
      dead.onclose?.(new CloseEvent('close'));
      dead.onclose = null;
      dead.onmessage = null;
      dead.close();
      reconnectNow();
    };

    /** Vuelve a haber motivo para insistir: si se estaba esperando, se conecta ya. */
    const reconnectNow = () => {
      attempts = 0;
      if (reconnectTimer === null) return;
      clearTimeout(reconnectTimer);
      connectWebSocket();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      reconnectNow();
      if (resumeTimer !== null) clearTimeout(resumeTimer);
      resumeTimer = null;
      if (ws?.readyState !== WebSocket.OPEN) return;
      const checked = ws;
      unanswered = 0;
      ping(checked);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (checked === ws && unanswered > 0) dropDead();
      }, RESUME_CHECK_MS);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', reconnectNow);

    connectWebSocket();

    return () => {
      disposed = true;
      onAuthToken();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', reconnectNow);
      setSocketConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (resumeTimer) clearTimeout(resumeTimer);
      if (invalidationTimer !== null) clearTimeout(invalidationTimer);
      if (leagueTimer !== null) clearTimeout(leagueTimer);
      pendingInvalidations.clear();
      if (ws) {
        ws.onclose = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.close();
      }
      if (wsPingInterval) clearInterval(wsPingInterval);
    };
  }, [queryClient]);
}
