import type { StatusFilter } from '../../utils/matchday';
import AnimatedNumber from '../AnimatedNumber';
import Tabs from '../Tabs';

interface StatusFilterTabsProps {
  value: StatusFilter;
  onChange: (filter: StatusFilter) => void;
  counts: { upcoming: number; pending: number; finished: number };
}

/** Pestañas de filtro: por jugar, los que aún no tienen predicción y finalizados. */
export default function StatusFilterTabs({ value, onChange, counts }: StatusFilterTabsProps) {
  return (
    <Tabs
      className="mb-3.5"
      aria-label="Filtro de partidos"
      fill
      items={[
        { id: 'UPCOMING', label: 'Por jugar', count: <AnimatedNumber value={counts.upcoming} /> },
        {
          id: 'PENDING',
          label: 'Por completar',
          count: <AnimatedNumber value={counts.pending} />,
        },
        {
          id: 'FINISHED',
          label: 'Finalizados',
          count: <AnimatedNumber value={counts.finished} />,
        },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}
