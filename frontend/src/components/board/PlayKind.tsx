import { useNavigate } from 'react-router-dom';
import Tabs from '../Tabs';
import { boardNew, boardTournamentLink } from './boardRoutes';

/** Qué se empieza: una partida suelta o un torneo. Se cambia sin dejar rastro en «Atrás». */
export default function PlayKind({ current }: { current: 'match' | 'tournament' }) {
  const navigate = useNavigate();
  return (
    <Tabs
      items={[
        { id: 'match', label: 'Partida' },
        { id: 'tournament', label: 'Torneo' },
      ]}
      value={current}
      onChange={(next) =>
        next !== current &&
        void navigate(next === 'match' ? boardNew : boardTournamentLink('nuevo'), { replace: true })
      }
      aria-label="Qué empezar"
      fill
      className="board-play-kind"
    />
  );
}
