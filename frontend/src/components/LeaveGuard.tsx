import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { closeConfirm, confirmAction, type ConfirmOptions } from '../utils/confirmAction';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../utils/unsavedChanges';

/**
 * Pide confirmación antes de ir a otra pantalla si la actual tiene cambios de predicción sin guardar
 * (los que declara `useUnsavedChanges`). Si se guardan mientras se pregunta, sigue sin preguntar.
 */
export default function LeaveGuard() {
  const message = useUnsavedChangesStore(unsavedChangesMessage);
  /** La pregunta de aquí, mientras está abierta. */
  const askingRef = useRef<ConfirmOptions | null>(null);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const hold =
      currentLocation.pathname !== nextLocation.pathname &&
      unsavedChangesMessage(useUnsavedChangesStore.getState()) !== null;
    // «Atrás» con la pregunta en pantalla la cierra: se sigue aquí.
    const asked = askingRef.current;
    if (hold && asked) queueMicrotask(() => closeConfirm(asked));
    return hold;
  });
  const blocked = blocker.state === 'blocked';

  useEffect(() => {
    if (!blocked || message === null) return undefined;
    let asking = true;
    const question = { ...leaveDialog(message), holdsNavigation: true };
    askingRef.current = question;
    void confirmAction(question).then((leave) => {
      if (!asking) return;
      askingRef.current = null;
      if (leave) blocker.proceed?.();
      else blocker.reset?.();
    });
    return () => {
      asking = false;
      askingRef.current = null;
      closeConfirm(question);
    };
    // `blocker` cambia en cada render; lo que decide es si hay una navegación retenida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, message]);

  // Ya no queda nada por guardar: la navegación retenida sigue su camino.
  useEffect(() => {
    if (blocked && message === null) blocker.proceed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, message]);

  return null;
}
