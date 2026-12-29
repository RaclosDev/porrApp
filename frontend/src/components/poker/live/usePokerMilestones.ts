import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

/** El aviso del hito, para que el siguiente lo sustituya y el cierre lo quite. */
export const MILESTONE_TOAST = 'poker-milestone';

/** Hitos de la mesa ya avisados en esta sesión del navegador: uno por torneo y estado (O2). */
const announcedMilestones = new Set<string>();

/**
 * Hitos de la mesa (O2): burbuja y entrada en premios, avisados una vez por torneo. Solo cuando alguien
 * cae mientras se mira: al abrir con la mesa ya en ese punto no se avisa.
 */
export function usePokerMilestones(sessionId: number, playersLeft: number, prizePlaces: number) {
  const previousActive = useRef<number | null>(null);
  useEffect(() => {
    const before = previousActive.current;
    previousActive.current = playersLeft;
    if (before === null || playersLeft >= before || prizePlaces < 2) return;
    const milestone =
      playersLeft === prizePlaces + 1 ? 'bubble' : playersLeft === prizePlaces ? 'money' : null;
    if (!milestone || playersLeft < 2) return;
    const key = `${sessionId}:${milestone}`;
    if (announcedMilestones.has(key)) return;
    announcedMilestones.add(key);
    toast(
      milestone === 'bubble'
        ? 'Burbuja: quien caiga ahora se queda sin premio'
        : 'Ya estáis todos en premios',
      // Sale sobre la lista: sin nada que pulsar, deja pasar los toques.
      { id: MILESTONE_TOAST, style: { pointerEvents: 'none' } },
    );
  }, [playersLeft, prizePlaces, sessionId]);
}
