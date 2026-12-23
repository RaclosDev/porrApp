import AutosaveStatus from './AutosaveStatus';

interface Props {
  status: 'saving' | 'saved' | 'unsent' | null;
  error: string;
  retry: () => void;
}

/** Cómo va el guardado de un cuadro; si ha fallado, por qué y «Reintentar». */
export default function BracketSaveStatus({ status, error, retry }: Props) {
  if (!error) return <AutosaveStatus state={status} />;
  return (
    <>
      <span role="alert" className="text-[var(--miss)]">
        {error}
      </span>{' '}
      <button type="button" className="glass-btn" onClick={retry}>
        Reintentar
      </button>
    </>
  );
}
