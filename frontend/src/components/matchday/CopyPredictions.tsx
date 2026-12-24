import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { copyMatchdayPredictions, fetchCopyTargets } from '../../services/api';
import { myGroupsQuery } from '../../services/queries';
import { queryKeys } from '../../services/queryKeys';
import type { CopyTarget, Group } from '../../types/api';
import { errorMessage } from '../../utils/errors';
import { competitionsOf, sharesMatches } from '../../utils/copyTargets';

interface Props {
  groupId: string;
  round: string;
  user: string;
}

const EMPTY_GROUPS: Group[] = [];

/**
 * Con la jornada ya predicha, llevar lo mismo a otra liga tuya con los mismos partidos. Solo aparece si
 * allí falta algo por predecir, y nunca cambia lo que ya tenga.
 */
export default function CopyPredictions({ groupId, round, user }: Props) {
  const queryClient = useQueryClient();
  const [choosing, setChoosing] = useState(false);
  const [done, setDone] = useState('');
  // El botón pulsado desaparece al terminar: el foco pasa a lo que se ha hecho.
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (done) status.current?.focus();
  }, [done]);

  // Con una sola liga, o si ninguna otra juega estas competiciones, no se pregunta nada al servidor.
  const { data: groups = EMPTY_GROUPS } = useQuery(myGroupsQuery(true));
  const here = groups.find((group) => String(group.id) === groupId);
  const competitions = competitionsOf(here);
  const possible = groups.some((group) => group !== here && sharesMatches(group, competitions));

  const targetsKey = queryKeys.copyTargets(groupId, user, round);
  const { data: targets = [] } = useQuery({
    queryKey: targetsKey,
    queryFn: () => fetchCopyTargets(groupId, round),
    enabled: possible,
    // En la otra liga se puede haber predicho hace un momento.
    staleTime: 0,
    retry: false,
  });

  // `isPending` tarda un repintado y el segundo toque puede llegar antes.
  const sent = useRef(false);
  const copy = useMutation({
    // Sin red falla y se dice, en vez de quedarse esperando y enviarse más tarde por su cuenta.
    networkMode: 'always',
    mutationFn: (target: CopyTarget) => copyMatchdayPredictions(groupId, target.leagueId, round),
    onSuccess: ({ saved }, target) => {
      setChoosing(false);
      setDone(
        saved === 0
          ? `No faltaba nada en ${target.leagueName}`
          : `✓ ${saved} ${saved === 1 ? 'predicción copiada' : 'predicciones copiadas'} en ${target.leagueName}`,
      );
      queryClient.setQueryData<CopyTarget[]>(targetsKey, (previous) =>
        previous?.filter((item) => item.leagueId !== target.leagueId),
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.matchdayFixtures(target.leagueId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(target.leagueId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() });
    },
    onSettled: () => {
      sent.current = false;
    },
  });

  const button = (target: CopyTarget, label: string) => (
    <button
      key={target.leagueId}
      type="button"
      className="glass-btn w-full min-h-[44px]"
      disabled={copy.isPending}
      onClick={() => {
        if (sent.current) return;
        sent.current = true;
        copy.mutate(target);
      }}
    >
      <span className="truncate">
        {copy.isPending && copy.variables.leagueId === target.leagueId ? 'Copiando…' : label}
      </span>
    </button>
  );

  return (
    <div className="mt-3.5 flex flex-col gap-2">
      {targets.length === 1 && button(targets[0], `Copiar a ${targets[0].leagueName}`)}
      {targets.length > 1 && (
        <button
          type="button"
          className="glass-btn w-full min-h-[44px]"
          aria-expanded={choosing}
          onClick={() => setChoosing((open) => !open)}
        >
          Copiar a otra liga
        </button>
      )}
      {targets.length > 1 && choosing && targets.map((target) => button(target, target.leagueName))}
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className="m-0 text-center text-[13px] text-muted outline-none"
      >
        {copy.isPending || copy.isError ? '' : done}
      </p>
      {copy.isError && (
        <p role="alert" className="m-0 text-center text-[13px] text-red">
          {errorMessage(copy.error, 'No se pudieron copiar')}
        </p>
      )}
    </div>
  );
}
