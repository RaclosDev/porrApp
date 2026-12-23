import { pointsUnit } from '../../utils/points';
import type { ViewerPrediction } from '../../utils/predictionData';
import { type ViewerData } from './viewerTypes';
import { PlayerAvatar } from '../PlayerCard';
import AnimatedNumber from '../AnimatedNumber';
interface ViewerHeaderProps {
  handleClose: () => void;
  inline: boolean;
  onEdit: (() => void) | null;
  part: ViewerPrediction;
  points: ViewerData['points'];
}

/** Cabecera del visor: nombre, total de puntos y acciones. */
export default function ViewerHeader({
  handleClose,
  inline,
  onEdit,
  part,
  points,
}: ViewerHeaderProps) {
  // En su página es el título; en la ventana, un apartado.
  const Title = inline ? 'h1' : 'h3';
  return (
    <div className="flex justify-between items-center border-b border-b-line pb-2.5 mb-[15px] flex-wrap gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="sticker-frame shrink-0">
          <PlayerAvatar
            url={points.avatarUrl}
            userId={points.userId}
            name={part.user ?? ''}
            size={32}
            alone
          />
        </span>
        <Title className="poster-title text-main text-[1.5rem] m-0 min-w-0 break-words">
          Porra de <span className="marker-ink">{part.user}</span>
        </Title>
      </div>
      <div className="flex gap-2.5 items-center flex-wrap">
        {part.scorer && (
          <div className="text-[0.9375rem] text-muted">
            Pichichi: <strong className="text-main">{part.scorer}</strong>
          </div>
        )}
        <span className="marker-ink text-[1.25rem]" aria-label={`${points.total} puntos en total`}>
          <AnimatedNumber
            value={points.total}
            format={(n) => `${Math.round(n)} ${pointsUnit(Math.round(n))}`}
          />
        </span>
        {inline && onEdit ? (
          <button
            type="button"
            onClick={onEdit}
            className="glass-btn primary-btn py-[5px] px-3.5 text-[0.875rem] rounded-[8px] font-bold cursor-pointer flex items-center gap-1.5"
          >
            Editar porra
          </button>
        ) : !inline ? (
          <button
            type="button"
            onClick={handleClose}
            className="glass-btn py-[5px] px-3.5 text-[0.875rem] rounded-[8px] font-bold cursor-pointer"
          >
            Cerrar
          </button>
        ) : null}
      </div>
    </div>
  );
}
