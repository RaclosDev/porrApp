import AnimatedNumber from '../../AnimatedNumber';

/** Lleva a las predicciones que faltan por hacer. */
export default function PredictButton({
  pending,
  onClick,
  className = '',
}: {
  pending: number;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button type="button" className={`home-status-cta ${className}`.trim()} onClick={onClick}>
      Predecir{' '}
      <span className="home-status-count">
        <AnimatedNumber value={pending} />
      </span>
    </button>
  );
}
