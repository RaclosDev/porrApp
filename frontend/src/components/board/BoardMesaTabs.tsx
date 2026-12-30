import { useNavigate } from 'react-router-dom';
import type { BoardLeague } from '../../services/endpoints/board';
import { leaveDraft } from '../poker/leaveDraft';
import Tabs from '../Tabs';
import { boardMatchLink, boardNew, boardTournamentLink } from './boardRoutes';
import { openOnTable } from './openOnTable';

/**
 * Con algo en juego, una pestaña por partida o torneo para pasar de uno a otro, y la de empezar otro:
 * como las de los torneos abiertos del póker.
 */
export default function BoardMesaTabs({
  league,
  current,
}: {
  league: BoardLeague;
  /** `m-12`, `t-3` o `nueva`. */
  current: string | undefined;
}) {
  const navigate = useNavigate();
  const open = openOnTable(league);
  if (open.length === 0) return null;
  const go = (id: string) => {
    if (id === current) return;
    const [kind, number] = id.split('-');
    const to =
      kind === 'm'
        ? boardMatchLink(Number(number))
        : kind === 't'
          ? boardTournamentLink(Number(number))
          : boardNew;
    // Solo cambia la dirección, no la pantalla: `LeaveGuard` no preguntaría.
    void leaveDraft(() => void navigate(to, { replace: true }));
  };
  return (
    <Tabs
      className="board-mesa-tabs"
      aria-label="En la mesa"
      items={[...open, { id: 'nueva', label: 'Nueva' }]}
      value={current ?? null}
      onChange={go}
    />
  );
}
