import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchLeagueScoring, updateLeagueScoring } from '../services/api';
import { isApiError } from '../services/apiError';
import { queryKeys } from '../services/queryKeys';
import type { ScoringRuleKey, ScoringRules } from '../types/api';
import {
  applicableRuleKeys,
  leagueDraftToRules,
  sameRules,
  toDraft,
  type ScoringDraft,
} from '../utils/scoringRules';

/** Lo tocado: los valores cambiados y las reglas que había al empezar a cambiarlas. */
interface Edited {
  values: Partial<ScoringDraft>;
  seen: ScoringRules;
}

/**
 * Puntuación de una liga lista para editar: el borrador del administrador, su validación y el
 * guardado. Lo que no se toca sigue a lo que devuelve el servidor: así el cambio de otro
 * administrador entra en el borrador en vez de deshacerse al guardar.
 */
export function useScoringEditor(groupId: number | string, enabled: boolean) {
  const queryClient = useQueryClient();
  const [edited, setEdited] = useState<Edited | null>(null);

  const query = useQuery({
    queryKey: queryKeys.leagueScoring(groupId),
    queryFn: () => fetchLeagueScoring(groupId),
    enabled: enabled && Boolean(groupId),
  });
  const scoring = query.data;

  const draft = scoring ? { ...toDraft(scoring.rules), ...edited?.values } : null;
  const rules = draft && scoring ? leagueDraftToRules(draft, scoring) : null;
  const isValid = !edited || rules !== null;
  const isDirty = Boolean(edited && scoring && (!rules || !sameRules(rules, scoring.rules)));
  // Solo cuentan las reglas de esta liga: las de otros deportes no la hacen «personalizada».
  const ruleKeys = scoring ? applicableRuleKeys(scoring) : [];
  const isDefault = Boolean(
    rules && scoring && ruleKeys.every((key) => rules[key] === scoring.defaults[key]),
  );

  const mutation = useMutation({
    mutationFn: ({ rules, edited }: { rules: ScoringRules | null; edited: Edited | null }) => {
      if (!rules || !edited) throw new Error('Revisa los puntos: hay valores no válidos.');
      return updateLeagueScoring(groupId, rules, edited.seen);
    },
    // Otro administrador ha guardado antes: se enseña lo suyo con lo tocado aquí encima, para revisarlo.
    onError: async (error) => {
      if (!isApiError(error, 409)) return;
      const { data } = await query.refetch();
      if (data) setEdited((current) => current && { ...current, seen: data.rules });
    },
    onSuccess: (saved, submitted) => {
      queryClient.setQueryData(queryKeys.leagueScoring(groupId), saved);
      setEdited((current) =>
        current === submitted.edited ? null : current && { ...current, seen: saved.rules },
      );
      // Los puntos se recalculan en el servidor con las reglas nuevas.
      [
        queryKeys.leaderboard(groupId),
        queryKeys.leaderboardMatchdays(groupId),
        queryKeys.matchdayFixtures(groupId),
        queryKeys.predictionScore(),
      ].forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
    },
  });

  return {
    scoring,
    isLoading: query.isLoading,
    error: query.error,
    retry: query.refetch,
    draft,
    isDirty,
    isValid,
    isDefault,
    isSaving: mutation.isPending,
    setValue: (key: ScoringRuleKey, value: string) => {
      if (!scoring) return;
      setEdited((current) => ({
        seen: current?.seen ?? scoring.rules,
        values: { ...current?.values, [key]: value },
      }));
    },
    restoreDefaults: () => {
      if (!scoring) return;
      // Las reglas que esta liga no usa se quedan como están guardadas.
      const defaults = toDraft(scoring.defaults);
      setEdited((current) => ({
        seen: current?.seen ?? scoring.rules,
        values: Object.fromEntries(ruleKeys.map((key) => [key, defaults[key]])),
      }));
    },
    reset: () => setEdited(null),
    save: () => mutation.mutateAsync({ rules, edited }),
  };
}

export type ScoringEditor = ReturnType<typeof useScoringEditor>;
