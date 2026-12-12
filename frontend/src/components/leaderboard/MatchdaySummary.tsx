import { ChevronLeft, ChevronRight } from 'lucide-react';
import { displayRoundLabel } from '../../utils/matchday';
import type { MatchdayPoints } from '../../types/api';
import SelectMenu from '../SelectMenu';

interface MatchdaySummaryProps {
  matchday: MatchdayPoints;
  matchdays: MatchdayPoints[];
  selectedLabel: string | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  onSelect: (label: string) => void;
  onStep: (step: -1 | 1) => void;
  /** Liga de la UFC: cada jornada es una velada de peleas. */
  fightCard?: boolean;
}

/**
 * Selector de jornada de la clasificación, en una sola fila: el selector ya dice cuál es y si es la
 * actual, así que no repite título, estado ni número de partidos.
 */
export default function MatchdaySummary({
  matchday,
  matchdays,
  selectedLabel,
  canGoPrev,
  canGoNext,
  onSelect,
  onStep,
  fightCard = false,
}: MatchdaySummaryProps) {
  // La UFC va por veladas de peleas; la NFL (y las ligas de varias competiciones), por semanas: «Semana 9».
  const round = fightCard ? 'Velada' : /^Semana \d/.test(matchday.label) ? 'Semana' : 'Jornada';

  return (
    <div className="lb-matchday-panel lb-matchday-nav">
      <button
        type="button"
        className="lb-matchday-step"
        onClick={() => onStep(-1)}
        disabled={!canGoPrev}
        aria-label={`${round} anterior`}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>

      <SelectMenu
        className="lb-matchday-select"
        label={`Seleccionar ${round.toLowerCase()}`}
        value={selectedLabel || ''}
        onChange={onSelect}
        items={matchdays.map((option) => ({
          value: option.label,
          label: `${displayRoundLabel(option.label)}${option.current ? ' · actual' : ''}`,
        }))}
      />

      <button
        type="button"
        className="lb-matchday-step"
        onClick={() => onStep(1)}
        disabled={!canGoNext}
        aria-label={`${round} siguiente`}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
