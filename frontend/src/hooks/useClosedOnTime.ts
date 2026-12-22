import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { serverNow } from '../services/serverClock';
import type { MatchdayFixture } from '../types/api';
import { closePastDeadline } from '../utils/matchday';

/** Lo máximo que admite `setTimeout`: un cierre más lejano se vuelve a mirar entonces. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Los partidos con el cierre al día: al llegar la hora de `lockAt` pasan a cerrados sin esperar al
 * servidor, y se llama a `onClosed` para que confirme qué quedó guardado. Va con la hora del servidor,
 * no con la del móvil; mientras no se sepa, manda solo lo que diga el servidor.
 */
export function useClosedOnTime(
  fixtures: MatchdayFixture[],
  onClosed: () => void,
): MatchdayFixture[] {
  const [now, setNow] = useState<number | null>(null);
  const checkedAt = useRef(0);
  const notifyClosed = useEffectEvent(onClosed);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const current = serverNow();
      if (current === null) return;
      const deadlines = fixtures
        .filter((fixture) => !fixture.locked && fixture.lockAt)
        .map((fixture) => Date.parse(fixture.lockAt as string));
      const passed = deadlines.filter((deadline) => deadline <= current);
      if (passed.length > 0) setNow(current);
      if (passed.some((deadline) => deadline > checkedAt.current)) notifyClosed();
      checkedAt.current = current;
      const next = Math.min(...deadlines.filter((deadline) => deadline > current));
      if (Number.isFinite(next)) {
        timer = setTimeout(check, Math.min(next - current, MAX_TIMEOUT_MS));
      }
    };
    // En segundo plano los temporizadores se paran: al volver se mira otra vez.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fixtures]);

  return useMemo(() => closePastDeadline(fixtures, now), [fixtures, now]);
}
