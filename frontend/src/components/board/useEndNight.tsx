import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  closeNight,
  continueNight,
  fetchHistory,
  type BoardLeague,
  type NightHistory,
} from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import { celebrate } from '../../utils/celebrate';
import { confirmAction } from '../../utils/confirmAction';
import { ignoreDoubleTap } from '../../utils/ignoreDoubleTap';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import SheetDialog from '../SheetDialog';
import { nightCard } from './boardCards';
import { formatDay } from './boardFormat';
import { withNightClosed, withNightGoingOn } from './boardOptimistic';
import NightPodium from './NightPodium';
import { shareResult } from './shareCard';

/** Lo que pasa con lo que sigue abierto al terminar la noche, o nada si no queda nada. */
function leftOpen(league: BoardLeague) {
  const loose = league.playing.filter((match) => match.tournamentRound === null);
  const cup = league.playing.some((match) => match.tournamentRound !== null);
  return [
    loose.length === 1 &&
      (loose[0].entries > 0
        ? `${loose[0].gameName} se termina como está.`
        : `${loose[0].gameName} no tiene nada apuntado: se quita.`),
    loose.length > 1 && 'Las partidas abiertas se terminan como están; las vacías se quitan.',
    cup && 'El torneo puede seguir otro día.',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Terminar la noche a mano: se confirma, se cierra al instante y se enseña quién la ha ganado, lista para
 * compartir. `night` es la que se está jugando; sin ella (o ya terminada) no hay nada que terminar.
 */
export function useEndNight(board: ReturnType<typeof useBoardLeague>) {
  const queryClient = useQueryClient();
  const [ended, setEnded] = useState<NightHistory | null>(null);
  const { league } = board;
  const tonight = league?.tonight;
  // Un servidor antiguo no manda `closed` ni sabe terminarla.
  const night = tonight?.closed === false && tonight.matches.length > 0 ? tonight : undefined;

  const end = async () => {
    if (!league || !night) return;
    const confirmed = await confirmAction({
      title: '¿Terminar la noche?',
      message: leftOpen(league) || 'Queda guardada en el histórico.',
      confirmLabel: 'Terminar',
      tone: 'neutral',
    });
    if (!confirmed) return;
    const next = await board.changeOptimistic(
      () => closeNight(league.id, night.id),
      'No se pudo terminar la noche',
      withNightClosed,
    );
    if (!next) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.tracker(board.id) });
    // Los puntos de lo que seguía abierto los pone el servidor: el podio sale de su histórico.
    const page = await fetchHistory(league.id).catch(() => null);
    const result = page?.nights.find(({ id }) => id === night.id);
    if (result?.scores.some((score) => score.leaguePoints > 0)) {
      setEnded(result);
      celebrate();
    } else toast.success('Noche terminada');
  };

  const goOn = () =>
    league &&
    night &&
    void board.changeOptimistic(
      () => continueNight(league.id, night.id),
      'No se pudo guardar',
      withNightGoingOn,
    );

  const sheet = league && ended && (
    <SheetDialog
      title="Noche terminada"
      subtitle={formatDay(ended.playedOn)}
      onClose={() => setEnded(null)}
    >
      <div className="sheet-dialog-body board-night-over">
        <NightPodium night={ended} />
        <button
          type="button"
          className="glass-btn primary-btn"
          onClick={(event) => {
            ignoreDoubleTap(event);
            void shareResult(nightCard(league.name, ended));
          }}
        >
          <Share2 size={20} aria-hidden="true" />
          Compartir la noche
        </button>
      </div>
    </SheetDialog>
  );

  return { night, end: () => void end(), goOn, sheet };
}
