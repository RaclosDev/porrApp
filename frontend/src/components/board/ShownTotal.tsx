import type { BoardRules } from '../../services/endpoints/board';
import AnimatedNumber from '../AnimatedNumber';
import { shownTotal } from './boardFormat';

/**
 * Marcador de un lado: cuenta del valor anterior al nuevo cuando es un número. El tiempo (m:ss)
 * se pinta tal cual.
 */
export default function ShownTotal({ rules, total }: { rules: BoardRules; total: number }) {
  if (rules.mode === 'TIME') return <>{shownTotal(rules, total)}</>;
  const value = rules.mode === 'COUNTDOWN' && rules.start ? rules.start - total : total;
  return <AnimatedNumber value={value} />;
}
