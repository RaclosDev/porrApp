import { useEffect, useEffectEvent, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { wantsPending } from '../utils/toPending';

/** Alto de la cabecera fija más un respiro. */
const HEADER_OFFSET = 76;

/**
 * Quien llega para predecir no tiene que bajar por los partidos ya cerrados: la página se coloca en el
 * primero que le falta. Una sola vez por entrada, si no se ve ya y si nadie ha movido la página. La
 * marca del enlace se gasta: al recargar o volver atrás manda la posición que tenía.
 *
 * @param matchId primer partido por predecir, o null si no falta ninguno
 * @param ready los partidos y las predicciones ya son los definitivos
 */
export function useScrollToPending(matchId: number | null, ready: boolean) {
  const { state, search } = useLocation();
  const navigate = useNavigate();
  const done = useRef(!wantsPending(state));

  const place = useEffectEvent(() => {
    void navigate({ search }, { replace: true, state: null });
    const card = matchId === null ? null : document.getElementById(`partido-${matchId}`);
    if (!card || window.scrollY > 0) return;
    if (card.getBoundingClientRect().bottom <= window.innerHeight * 0.85) return;
    // Con el título de su día, si es el primero de ese día.
    const before = card.previousElementSibling;
    const target = before?.classList.contains('match-day') ? before : card;
    const top = target.getBoundingClientRect().top - HEADER_OFFSET;
    window.scrollTo({ top, left: 0, behavior: 'instant' });
  });

  useEffect(() => {
    if (done.current || !ready) return;
    done.current = true;
    place();
  }, [ready]);
}
