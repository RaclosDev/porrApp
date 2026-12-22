import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { leaguePredictionsQuery, myPredictionsQuery } from '../services/queries';
import { useAppStore } from '../store/useAppStore';
import type { PredictionSummary } from '../types/api';

const NO_PREDICTIONS: PredictionSummary[] = [];

/**
 * Pronósticos de todos los participantes de la liga activa. Los piden solo las pantallas que los
 * usan; `useLeagueRanking().participantsHashes` lee los mismos datos de la caché sin pedirlos.
 */
export function useLeaguePredictions(): PredictionSummary[] {
  const activeGroupId = useAppStore((state) => state.activeGroupId);
  const { data } = useQuery(leaguePredictionsQuery(activeGroupId));
  return Array.isArray(data) ? data : NO_PREDICTIONS;
}

/** Si no se sabe qué tiene guardado el usuario: un editor abierto así saldría vacío y lo pisaría. */
export function useMyPredictionLoad() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const { data, isLoading, isError, refetch } = useQuery(myPredictionsQuery(isAuthenticated));
  return { loading: isLoading, failed: isError && data === undefined, retry: refetch };
}

/** Pronóstico del usuario en la liga activa, sacado de los suyos (`/predictions/mine`). */
export function useMyLeaguePrediction(): PredictionSummary | undefined {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const activeGroupId = useAppStore((state) => state.activeGroupId);
  const { data } = useQuery(myPredictionsQuery(isAuthenticated));
  return useMemo(() => {
    if (!activeGroupId || !Array.isArray(data)) return undefined;
    return data.find((p) => p.groupId != null && String(p.groupId) === activeGroupId);
  }, [data, activeGroupId]);
}
