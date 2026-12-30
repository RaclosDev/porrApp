import BidsInput from './BidsInput';
import CategoriesInput from './CategoriesInput';
import CoopInput from './CoopInput';
import DuelInput from './DuelInput';
import FallInput from './FallInput';
import PointsInput from './PointsInput';
import TimeInput from './TimeInput';
import WinnerInput from './WinnerInput';
import type { EntryInputProps } from './sheetTypes';

/** Cómo se apunta lo siguiente (o se corrige un apunte), según la forma de puntuar del juego. */
export default function EntryInput(props: EntryInputProps) {
  const { sheet, rules } = props.match;
  switch (rules.mode) {
    case 'ELIMINATION':
      return <FallInput {...props} />;
    case 'BIDS':
      return <BidsInput {...props} />;
    case 'CATEGORIES':
      return <CategoriesInput {...props} />;
    case 'TIME':
      return <TimeInput {...props} />;
  }
  if (sheet === 'WINNER' || sheet === 'ROUND_WINS' || (sheet === 'VERSUS' && rules.target)) {
    return <WinnerInput {...props} />;
  }
  if (sheet === 'VERSUS') return <DuelInput {...props} />;
  return sheet === 'COOP' ? <CoopInput {...props} /> : <PointsInput {...props} />;
}
