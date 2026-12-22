import { useNavigate } from 'react-router-dom';
import { useBracketToFill } from '../../hooks/useBracketToFill';

/** «Rellenar mi porra», en la cabecera de una liga de cuadro mientras no se haya hecho. */
export default function FillBracketButton({ locked }: { locked: boolean }) {
  const toFill = useBracketToFill();
  const navigate = useNavigate();
  if (!toFill) return null;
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
