import { useRef, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { PokerLeagueData } from '../../services/endpoints/poker';
import { applyOptimistic, type OptimisticChange } from '../../services/optimistic';
import { errorMessage } from '../../utils/errors';
import type { PokerPreview } from './pokerOptimistic';

export interface QueuedMark {
  /** Qué se marca y cómo se veía: dos iguales seguidas son el mismo toque y solo cuenta una. */
  id: string;
  /** De quién es, para decir cuáles no han entrado. */
  name: string;
  /** Recibe la liga que devolvió la anterior (o la que se veía al tocar, si no hay ninguna delante). */
  send: (league: PokerLeagueData) => Promise<PokerLeagueData>;
  preview: PokerPreview;
}

interface Waiting extends QueuedMark {
  painted: Promise<OptimisticChange>;
  done: (saved: boolean) => void;
}

const names = new Intl.ListFormat('es', { type: 'conjunction' });

/**
 * Las marcas de la mesa, en fila: se ven al momento y se mandan de una en una, para que con la red lenta no se
 * pierda la del siguiente jugador. Si una falla, las que esperaban no se mandan: se quitan de la pantalla y se dice
 * de quién eran (la que falló pudo llegar a entrar).
 */
export function usePokerQueue(
  queryKey: QueryKey,
  /** Guarda la respuesta del servidor; `painted` es lo que se enseña, con las que aún esperan. */
  onAnswer: (data: PokerLeagueData, painted: PokerLeagueData) => void,
) {
  const client = useQueryClient();
  const waiting = useRef<Waiting[]>([]);
  const running = useRef(false);
  /** La última liga confirmada por el servidor. */
  const base = useRef<PokerLeagueData | null>(null);
  const [pending, setPending] = useState(false);

  async function fail(reason: unknown) {
    const lost = waiting.current;
    const confirmed = base.current;
    waiting.current = [];
    for (const { painted } of lost) (await painted).release();
    // Lo que se haya tocado mientras tanto sigue en la fila y en la pantalla.
    client.setQueryData(
      queryKey,
      waiting.current.reduce((data, { preview }) => data && preview(data), confirmed),
    );
    base.current = confirmed;
    void client.invalidateQueries({ queryKey, exact: true });
    const message = errorMessage(reason, 'No se pudo guardar el cambio.');
    const who = names.format(new Set(lost.map(({ name }) => name)));
    toast.error(lost.length > 1 ? `${message.replace(/\.$/, '')}. Revisa a ${who}` : message);
    lost.forEach(({ done }) => done(false));
  }

  async function run(before: Promise<PokerLeagueData | null> | null) {
    running.current = true;
    setPending(true);
    base.current = (await before) ?? base.current;
    while (waiting.current.length > 0) {
      const mark = waiting.current[0];
      try {
        const change = await mark.painted;
        const data = await mark.send(base.current as PokerLeagueData);
        waiting.current = waiting.current.slice(1);
        base.current = data;
        change.release();
        onAnswer(
          data,
          waiting.current.reduce((league, { preview }) => preview(league), data),
        );
        mark.done(true);
      } catch (reason) {
        await fail(reason);
      }
    }
    running.current = false;
    setPending(false);
  }

  return {
    /** Hay marcas sin confirmar. */
    pending,
    isRunning: () => running.current,
    /** `before`: un cambio de otro tipo que aún no ha contestado. */
    add(mark: QueuedMark, before: Promise<PokerLeagueData | null> | null) {
      if (waiting.current.at(-1)?.id === mark.id) return Promise.resolve(false);
      if (waiting.current.length === 0) {
        base.current = client.getQueryData<PokerLeagueData>(queryKey) ?? null;
      }
      return new Promise<boolean>((done) => {
        const painted = applyOptimistic<PokerLeagueData>(client, {
          queryKey,
          update: mark.preview,
        });
        waiting.current = [...waiting.current, { ...mark, painted, done }];
        if (!running.current) void run(before);
      });
    },
  };
}
