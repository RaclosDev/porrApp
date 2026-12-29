import AutosaveStatus from './AutosaveStatus';

interface Props {
  status: 'saving' | 'saved' | 'unsent' | null;
  error: string;
  retry: () => void;
  /** El fallo, fijo bajo la cabecera como lo que falta por elegir: en su sitio bajaría el cuadro bajo el dedo. */
  fixed?: boolean;
}

/** Cómo va el guardado de un cuadro; si ha fallado, por qué y «Reintentar». */
export default function BracketSaveStatus({ status, error, retry, fixed }: Props) {
  if (!error) return <AutosaveStatus state={status} />;
  return (
    <span className={fixed ? 'custom-bracket-missing content-in' : undefined}>
      <span role="alert" className="text-[var(--miss)]">
        {error}
      </span>{' '}
      <button type="button" className="glass-btn" onClick={retry}>
        Reintentar
      </button>
    </span>
  );
}
