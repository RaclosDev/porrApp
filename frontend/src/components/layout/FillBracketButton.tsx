import { useNavigate } from 'react-router-dom';
import { useLeagueMatches, useSession } from '../../context/leagueData';
import { useLateEntryClosed } from '../../hooks/useCustomLock';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';

/** «Rellenar mi porra», en la cabecera de una liga de cuadro mientras no se haya hecho. */
export default function FillBracketButton({ locked }: { locked: boolean }) {
  const { userName } = useSession();
  const { loading } = useLeagueMatches();
  // Basta con los pronósticos propios: la lista de toda la liga solo la piden las pantallas que la usan.
  const myPrediction = useMyLeaguePrediction();
  const lateEntryClosed = useLateEntryClosed();
  const navigate = useNavigate();
  if (loading || lateEntryClosed || (userName && myPrediction)) return null;
  return (
    <button
      id="btn-complete-my-prediction-header"
      className={`glass-btn primary-btn header-porra-cta py-1.5 px-3.5 min-h-9.5 rounded-[10px] font-bold text-[0.875rem] whitespace-nowrap ${locked ? 'cursor-not-allowed opacity-[0.4]' : 'cursor-pointer opacity-[1]'}`}
      onClick={() => navigate('/prediction')}
      disabled={locked}
      aria-label="Rellenar mi porra"
      title="Rellenar mi porra"
    >
      <span className="header-porra-cta-label">Rellenar mi porra</span>
      <span className="header-porra-cta-short" aria-hidden="true">
        Rellenar
      </span>
    </button>
  );
}
