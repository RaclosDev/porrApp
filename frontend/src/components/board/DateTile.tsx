import { parseIsoDay } from '../../utils/format';

/** El día de una quedada como una hoja de calendario; al lado va siempre la fecha escrita. */
export default function DateTile({ day }: { day: string }) {
  const date = parseIsoDay(day);
  return (
    <span className="board-date" aria-hidden="true">
      <small>{date.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</small>
      <strong>{date.getDate()}</strong>
    </span>
  );
}
