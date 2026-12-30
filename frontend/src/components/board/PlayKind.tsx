import { useNavigate } from 'react-router-dom';
import Tabs from '../Tabs';

const KINDS = [
  { id: '/partida', label: 'Partida' },
  { id: '/torneo', label: 'Torneo' },
] as const;

/** Qué se empieza: una partida suelta o un torneo. Se cambia sin dejar rastro en «Atrás». */
export default function PlayKind({ current }: { current: (typeof KINDS)[number]['id'] }) {
  const navigate = useNavigate();
  return (
    <Tabs
      items={KINDS}
      value={current}
      onChange={(to) => to !== current && void navigate(to, { replace: true })}
      aria-label="Qué empezar"
      fill
      className="board-play-kind"
    />
  );
}
