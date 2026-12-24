import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { requestedMatch, wantsPending } from '../utils/toPending';

/** Alto de la cabecera fija más un respiro. */
const HEADER_OFFSET = 76;

/**
 * Quien llega para predecir no tiene que bajar por los partidos ya cerrados: la página se coloca en el
 * primero que le falta; quien ha tocado un partido en la portada, en ese. Una sola vez por entrada, si no
 * se ve ya y si nadie ha tocado ni movido la página. La marca del enlace se gasta: al recargar o volver
 * atrás manda la posición que tenía.
 *
 * @param matchId primer partido por predecir, o null si no falta ninguno
 * @param ready los partidos y las predicciones ya son los definitivos
 */
export function useScrollToPending(matchId: number | null, ready: boolean) {
  const { state, search } = useLocation();
  const navigate = useNavigate();
  const [tapped] = useState(() => requestedMatch(state));
  const done = useRef(tapped === null && !wantsPending(state));
  const target = tapped ?? matchId;

  const place = useEffectEvent((touched: boolean) => {
    void navigate({ search }, { replace: true, state: null });
    const card = target === null ? null : document.getElementById(`partido-${target}`);
    if (touched || !card || window.scrollY > 0) return;
    if (card.getBoundingClientRect().bottom <= window.innerHeight * 0.85) return;
    // Con el título de su día, si es el primero de ese día.
    const before = card.previousElementSibling;
    const start = before?.classList.contains('match-day') ? before : card;
    const top = start.getBoundingClientRect().top - HEADER_OFFSET;
    window.scrollTo({ top, left: 0, behavior: 'instant' });
  });

  // Con mala cobertura la respuesta tarda: quien ya está eligiendo no pierde el partido bajo el dedo.
  useEffect(() => {
    if (done.current) return;
    const cancel = () => {
      if (done.current) return;
      done.current = true;
      place(true);
    };
    const events = ['pointerdown', 'keydown'] as const;
    for (const event of events) window.addEventListener(event, cancel, { once: true });
    return () => {
      for (const event of events) window.removeEventListener(event, cancel);
    };
  }, []);

  // El partido tocado no depende de lo que falte por predecir: basta con que ya esté pintado.
  useEffect(() => {
    if (done.current) return;
    const painted = tapped !== null && document.getElementById(`partido-${tapped}`) !== null;
    if (!ready && !painted) return;
    done.current = true;
    place(false);
  });
}
