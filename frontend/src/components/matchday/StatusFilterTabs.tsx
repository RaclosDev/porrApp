import type { StatusFilter } from '../../utils/matchday';
import AnimatedNumber from '../AnimatedNumber';

interface StatusFilterTabsProps {
  value: StatusFilter;
  onChange: (filter: StatusFilter) => void;
  counts: { upcoming: number; pending: number; finished: number };
}

const TABS: {
  filter: StatusFilter;
  label: string;
  modifier: string;
  count: keyof StatusFilterTabsProps['counts'];
}[] = [
  { filter: 'UPCOMING', label: 'Por jugar', modifier: '', count: 'upcoming' },
  { filter: 'PENDING', label: 'Por completar', modifier: ' is-pending', count: 'pending' },
  { filter: 'FINISHED', label: 'Finalizados', modifier: ' is-finished', count: 'finished' },
];

/** Pestañas de filtro: por jugar, los que aún no tienen predicción y finalizados. */
export default function StatusFilterTabs({ value, onChange, counts }: StatusFilterTabsProps) {
  return (
    <div className="md-filters" role="tablist" aria-label="Filtro de partidos">
      {TABS.map(({ filter, label, modifier, count }) => (
        <button
          key={filter}
          type="button"
          role="tab"
          aria-selected={value === filter}
          onClick={() => onChange(filter)}
          className={`md-filter${modifier}${value === filter ? ' is-active' : ''}`}
        >
          {label}{' '}
          <b>
            <AnimatedNumber value={counts[count]} />
          </b>
        </button>
      ))}
    </div>
  );
}
