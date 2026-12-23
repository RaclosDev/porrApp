import { useEffect, useState } from 'react';
import { passkeysSupported } from '../utils/webauthn';
import {
  passkeyPromptAnswered,
  passkeyPromptRipe,
  platformPasskeyAvailable,
} from '../utils/passkeyPrompt';

/**
 * Si toca ofrecer una llave de acceso: con sesión, en un dispositivo con Face ID, Touch ID, huella
 * o Windows Hello, sin haber respondido ya con esta cuenta en este dispositivo y nunca el primer día.
 * `due` dice que toca; `show`, que además es el momento (`ready`): la pantalla ha cargado.
 */
export function usePasskeyPrompt(userId: string, active: boolean, ready = true) {
  // Para qué cuenta puede ofrecerse ya: al cambiar de cuenta sin recargar se vuelve a mirar.
  const [availableFor, setAvailableFor] = useState('');
  // Fuerza a releer la respuesta guardada tras responder.
  const [, setAnsweredAt] = useState(0);
  const answered = !userId || passkeyPromptAnswered(userId);
  const wanted = active && !answered && passkeysSupported();

  useEffect(() => {
    if (!wanted || !passkeyPromptRipe(userId)) return;
    let current = true;
    void platformPasskeyAvailable().then((ok) => {
      if (current) setAvailableFor(ok ? userId : '');
    });
    return () => {
      current = false;
    };
  }, [wanted, userId]);

  const due = wanted && availableFor === userId;
  return {
    due,
    show: due && ready,
    done: () => setAnsweredAt(Date.now()),
  };
}
