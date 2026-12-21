import type { ParticipantScore } from '../../../types/api';
import AnimatedNumber from '../../AnimatedNumber';
import PredictButton from './PredictButton';

/** Tu puesto en la liga y las predicciones que te faltan. */
export default function StatusBar({
  me,
  rank,
  rankedTotal,
  feeNote,
  pending,
  hasMatches,
  onRanking,
  onPredict,
}: {
  me?: ParticipantScore;
  /** Sin puesto mientras la cuota está pendiente. */
  rank?: number | null;
  rankedTotal: number;
  feeNote?: string | null;
  pending: number;
  hasMatches: boolean;
  onRanking: () => void;
  onPredict: () => void;
}) {
  return (
    <div className="home-status flat-panel content-in">
      {me && (
        <button type="button" className="home-status-me" onClick={onRanking}>
          <span className="home-status-label">Tu puesto</span>
          <span className="home-status-value">
            {rank ? (
              <>
                <strong>
                  <AnimatedNumber value={rank} />.<span className="ordinal">º</span>
                </strong>{' '}
                de {rankedTotal} · <AnimatedNumber value={me.total || 0} /> pts
              </>
            ) : (
              <>Falta pagar la cuota</>
            )}
          </span>
          {!rank && feeNote && <span className="home-status-fee">{feeNote}</span>}
        </button>
      )}
      {pending > 0 ? (
        <PredictButton pending={pending} onClick={onPredict} />
      ) : (
        me && hasMatches && <span className="home-status-ok">Todo completado</span>
      )}
    </div>
  );
}
