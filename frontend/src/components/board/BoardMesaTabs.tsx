import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { BoardLeague } from '../../services/endpoints/board';
import { leaveDraft } from '../poker/leaveDraft';
import Tabs from '../Tabs';
import { boardMatchLink, boardNew, boardTournamentLink } from './boardRoutes';
import { openOnTable } from './openOnTable';

/**
 * La fila de arriba de la Mesa: una pestaña por partida o torneo en juego y, fijo al final, el «+» de
 * empezar otro, que al tocarlo da a elegir entre partida suelta y torneo.
 */
export default function BoardMesaTabs({
  league,
  current,
}: {
  league: BoardLeague;
  /** `m-12`, `t-3`, `nueva` o `torneo`. */
  current: string | undefined;
}) {
  const navigate = useNavigate();
  const open = openOnTable(league);
  const starting = current === 'nueva' || current === 'torneo';
  const go = (id: string) => {
    if (id === current) return;
    const [kind, number] = id.split('-');
    const to =
      kind === 'm'
        ? boardMatchLink(Number(number))
        : kind === 't'
          ? boardTournamentLink(Number(number))
          : kind === 'torneo'
            ? boardTournamentLink('nuevo')
            : boardNew;
    // Solo cambia la dirección, no la pantalla: `LeaveGuard` no preguntaría.
    void leaveDraft(() => void navigate(to, { replace: true }));
  };
  // Solo cabe un torneo al día.
  const choice = starting && (current === 'torneo' || !league.tonight?.format);
  const kind = choice && (
    <Tabs
      className="board-mesa-kind"
      aria-label="Qué empezar"
      fill={open.length === 0}
      items={[
        { id: 'nueva', label: 'Partida' },
        { id: 'torneo', label: 'Torneo' },
      ]}
      value={current}
      onChange={go}
    />
  );
  if (open.length === 0) return kind || null;
  return (
    <div className="board-mesa-row">
      <Tabs
        aria-label="En la mesa"
        items={open}
        value={starting ? null : (current ?? null)}
        onChange={go}
      />
      {/* El «+» se abre en lo que se puede empezar: la fila es la misma. */}
      {kind || (
        <button
          type="button"
          className="board-mesa-add"
          aria-label="Empezar otra"
          title="Empezar otra"
          aria-current={starting || undefined}
          onClick={() => go('nueva')}
        >
          <Plus size={22} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
