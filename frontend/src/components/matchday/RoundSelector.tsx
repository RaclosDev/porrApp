import { ChevronLeft, ChevronRight } from 'lucide-react';
import { displayRoundLabel } from '../../utils/matchday';
import { roundWord } from '../../utils/roundWord';
import SelectMenu from '../SelectMenu';

interface RoundSelectorProps {
  rounds: string[];
  selected: string | null;
  /** Posición de la jornada elegida en `rounds`; -1 si no hay ninguna. */
  index: number;
  onSelect: (round: string) => void;
  /** Liga de la UFC: cada jornada es una velada de peleas. */
  fightCard?: boolean;
}

/** Selector de jornada con botones de anterior y siguiente. */
export default function RoundSelector({
  rounds,
  selected,
  index,
  onSelect,
  fightCard,
}: RoundSelectorProps) {
  const round = roundWord(selected, fightCard);
  return (
    <div className="md-round-bar">
      <button
        type="button"
        className="glass-btn md-round-step"
        onClick={() => onSelect(rounds[index - 1])}
        disabled={index <= 0}
        aria-label={`${round} anterior`}
      >
        <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
      </button>

      <SelectMenu
        className="md-round-select"
        label={`Seleccionar ${round.toLowerCase()}`}
        value={selected || ''}
        onChange={onSelect}
        items={rounds.map((r) => ({ value: r, label: displayRoundLabel(r) }))}
      />

      <button
        type="button"
        className="glass-btn md-round-step"
        onClick={() => onSelect(rounds[index + 1])}
        disabled={index === -1 || index >= rounds.length - 1}
        aria-label={`${round} siguiente`}
      >
        <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
