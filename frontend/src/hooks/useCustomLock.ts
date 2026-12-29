import { useQuery } from '@tanstack/react-query';
import { fetchCustomLockState, type CustomLockState } from '../services/api';
import { serverNow } from '../services/serverClock';
import { queryKeys } from '../services/queryKeys';
import { formatMatchDate } from '../utils/matchday';
import type { PredictionSummary } from '../types/api';
import { useActiveLeague, useSession } from '../context/leagueData';

const REFRESH_MS = 60_000;

/** El cierre de todos: a quien movió un partido se le cierra antes, y lo de los demás sigue oculto. */
const everyone = <T extends CustomLockState | undefined>(state: T): CustomLockState | T =>
  state?.shared ?? state;

/** Cuánto hay cerrado: solo cambia cuando algo se cierra o se reabre. */
const closedParts = (state: CustomLockState) =>
  [state.lockedGroups, state.lockedPicks.flat().filter(Boolean)].map((parts) => parts.length) +
  `${state.fullyLocked}${state.standingsLocked}`;

/** Ha pasado la hora de un cierre desde que se pidió: lo guardado es de antes. */
export const closedSince = (lockAt: string | null | undefined, askedAt: number) => {
  const at = lockAt ? Date.parse(lockAt) : NaN;
  const now = serverNow() ?? Date.now();
  return at <= now && now - (Date.now() - askedAt) <= at + 1000;
};

/** Cada minuto y, si algo se cierra antes, un segundo después de su hora. */
export function untilNextLook(nextLockAt: string | null | undefined): number {
  // Ese segundo cuenta: si se repinta en medio, el aviso que faltaba no se retrasa un minuto.
  const left = nextLockAt ? Date.parse(nextLockAt) + 1000 - (serverNow() ?? Date.now()) : 0;
  return left > 0 ? Math.min(left, REFRESH_MS) : REFRESH_MS;
}

/**
 * Estado del cierre de una competición personalizada. En los modos por ronda y por partido se
 * cierra por partes, así que se vuelve a pedir mientras quede algo abierto.
 */
export function useCustomLock(groupId: string | null | undefined) {
  const { data, isError, refetch } = useQuery({
    queryKey: queryKeys.customLockState(groupId ?? undefined),
    queryFn: async ({ client, queryKey }) => {
      const before = client.getQueryData<CustomLockState>(queryKey);
      const state = await fetchCustomLockState(Number(groupId));
      // Las predicciones ajenas pedidas antes del cierre no traen lo que ahora se ve: con el cierre nuevo
      // parecería que nadie eligió. Se vacían, y lo que está en pantalla se vuelve a pedir.
      if (before && closedParts(everyone(before)) !== closedParts(everyone(state))) {
        void client.resetQueries({ queryKey: queryKeys.predictions(groupId ?? undefined) });
        void client.resetQueries({ queryKey: queryKeys.predictionViewer() });
      }
      return state;
    },
    staleTime: ({ state }) =>
      closedSince(everyone(state.data)?.nextLockAt, state.dataUpdatedAt) ? 0 : 300_000,
    enabled: Boolean(groupId),
    refetchInterval: ({ state }) =>
      everyone(state.data)?.fullyLocked ? false : untilNextLook(everyone(state.data)?.nextLockAt),
    // En segundo plano no se mira: al volver a la app puede haber empezado algo.
    refetchOnWindowFocus: ({ state }) => (everyone(state.data)?.fullyLocked ? false : 'always'),
  });
  const progressive = data?.mode === 'PER_ROUND' || data?.mode === 'PER_MATCH';
  return {
    state: data,
    /** No ha llegado nunca: no se sabe qué está abierto. */
    failed: isError && data === undefined,
    retry: refetch,
    /** Ya hay una regla de cierre: fecha fija, primer partido con fecha o cierre por partes. */
    configured: Boolean(data && (progressive || data.lockDate)),
    progressive,
    anyLocked: Boolean(data?.anyLocked),
    fullyLocked: Boolean(data?.fullyLocked),
    groupLocked: (group: string) => Boolean(data?.lockedGroups.includes(group)),
    pickLocked: (round: number, index: number) => Boolean(data?.lockedPicks[round]?.[index]),
  };
}

/** Guardada sin todo el cuadro: aún no estaban los cruces, o se cambió alguno después. */
export const hasPendingPicks = (saved: PredictionSummary): boolean =>
  !saved.data?.customRounds?.length ||
  saved.data.customRounds.some((round) => round.some((pick) => !pick));

const someTieLocked = (state: CustomLockState) =>
  state.lockedPicks.some((round) => round.some(Boolean));

export const closingLine = (verb: string, at: string) =>
  `${verb} ${formatMatchDate(at).replace(',', '')}`;

/**
 * «Cierra mar 29 dic, 19:26», o «Próximo cierre…» con algo ya cerrado; null si no queda nada con hora o si esa
 * persona ya no puede cambiar nada: sin porra, desde el primer cierre; con el cuadro a medias, desde el primer cruce.
 * En unas eliminatorias sorteadas siempre se puede seguir con lo que quede abierto. Mientras no llega el estado,
 * vale `lockDate`, la hora que ya trae la liga: si no, la línea saldría después y movería la pantalla.
 *
 * `manual`: torneo propio, con fechas opcionales. Por rondas o por partidos, lo que no tiene hora se cierra al apuntar
 * su resultado. En los otros modos no se dice: sin fecha de cierre todavía no se puede predecir.
 */
export const nextLockText = (
  state: CustomLockState | undefined,
  saved: PredictionSummary | null | undefined,
  lockDate?: string | null,
  manual = false,
): string | null => {
  if (!state) return lockDate ? closingLine('Cierra', lockDate) : null;
  const canChange =
    state.knockoutRounds ||
    (saved ? !someTieLocked(state) || !hasPendingPicks(saved) : !state.anyLocked);
  if (!canChange) return null;
  if (state.nextLockAt)
    return closingLine(
      state.anyLocked || state.lockedGroups.length ? 'Próximo cierre' : 'Cierra',
      state.nextLockAt,
    );
  const byRound = state.mode === 'PER_ROUND';
  if (!manual || state.fullyLocked || !(byRound || state.mode === 'PER_MATCH')) return null;
  if (!state.lockedPicks.flat().includes(false)) return null;
  return byRound
    ? 'Cada ronda se cierra con su primer resultado'
    : 'Cada cruce se cierra con su resultado';
};

/**
 * Si quien no tiene porra ya no puede entrar: en los cuadros propios, desde que se cierra el primer
 * cruce. Mientras no se sepa, cuenta como cerrado.
 */
export function useLateEntryClosed(): boolean {
  const { activeGroupId } = useSession();
  const { leagueKind } = useActiveLeague();
  const ownBracket = leagueKind === 'customBracket' || leagueKind === 'ownBracket';
  const { state, anyLocked } = useCustomLock(ownBracket ? activeGroupId : null);
  return ownBracket && (!state || anyLocked);
}
