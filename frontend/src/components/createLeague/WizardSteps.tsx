import { Check } from 'lucide-react';
import { LEAGUE_STEPS } from './draft/validation';

/**
 * Pasos del asistente. Se puede volver a cualquiera ya alcanzado; los siguientes se abren al
 * completar los anteriores. En móvil se ven solo los números y el paso actual con su nombre.
 */
export default function WizardSteps({
  current,
  reachable,
  usualRules,
  onSelect,
}: {
  current: number;
  /** Último paso al que se puede saltar (el primero con algo pendiente). */
  reachable: number;
  /** Las reglas son las habituales: quizá no se ha pasado por ellas. */
  usualRules: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <nav aria-label="Pasos para crear la liga">
      <ol className="create-league-steps">
        {LEAGUE_STEPS.map((step, index) => {
          const done = index < current;
          const isCurrent = index === current;
          const name = `Paso ${index + 1}: ${step.label}${done ? (usualRules && step.id === 'rules' ? ' (las habituales)' : ' (hecho)') : ''}`;
          const content = (
            <>
              <span className="create-league-step-num" aria-hidden="true">
                <span key={done ? 'done' : 'num'} className="icon-swap inline-flex">
                  {done ? <Check size={14} strokeWidth={3} /> : index + 1}
                </span>
              </span>
              <span className="create-league-step-label">{step.label}</span>
            </>
          );
          return (
            <li
              key={step.id}
              className={`create-league-step${isCurrent ? ' is-current' : ''}${done ? ' is-done' : ''}`}
            >
              {!isCurrent && index <= reachable ? (
                <button type="button" onClick={() => onSelect(index)} aria-label={name}>
                  {content}
                </button>
              ) : (
                <span aria-current={isCurrent ? 'step' : undefined} aria-label={name}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
