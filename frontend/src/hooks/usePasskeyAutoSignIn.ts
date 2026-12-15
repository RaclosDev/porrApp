import { useCallback, useEffect, useRef, useState } from 'react';
import { usePasskeySignIn, type SignInOptions } from './useGoogleSignIn';
import { whenSessionRestored, type PasskeyCeremony } from '../services/api';
import {
  discardPasskeyCeremony,
  holdPasskeyCeremony,
  peekPasskeyCeremony,
  replenishPasskeyCeremony,
  takePendingPasskeyCeremony,
  takeReadyPasskeyCeremony,
} from '../services/passkeyCeremony';
import { useAppStore } from '../store/useAppStore';
import {
  conditionalPasskeysAvailable,
  passkeysNeedTap,
  passkeysSupported,
} from '../utils/webauthn';
import { shouldOpenPasskeyAutomatically } from '../utils/passkeyPrompt';

/**
 * La llave se abre sola al mostrar la pantalla: el dispositivo ya entró con una y el navegador lo
 * permite sin un toque (Safari no: allí se ofrece en el teclado y con el botón).
 */
function opensAutomatically(): boolean {
  return shouldOpenPasskeyAutomatically() && !passkeysNeedTap();
}

/**
 * Si este dispositivo ya entró con una llave de acceso, la pide en cuanto aparece la pantalla de
 * acceso (huella o PIN) sin que haya que pulsar nada. Una vez cada vez que se muestra: si
 * la cierran, quedan los botones de siempre.
 *
 * @param active     la pantalla de acceso está a la vista
 * @param onSignedIn después de entrar (cerrar el diálogo, unirse a la liga…)
 */
export function usePasskeyAutoSignIn(
  active: boolean,
  onSignedIn?: () => void,
  options: SignInOptions = {},
) {
  const passkeySignIn = usePasskeySignIn(options);
  const tried = useRef(false);
  const latest = useRef({ passkeySignIn, onSignedIn });
  useEffect(() => {
    latest.current = { passkeySignIn, onSignedIn };
  });

  useEffect(() => {
    if (!active) {
      // Al volver a abrirse la pantalla de acceso se puede ofrecer otra vez.
      tried.current = false;
      return;
    }
    if (tried.current || !passkeysSupported() || !opensAutomatically()) return;
    tried.current = true;
    let cancelled = false;
    let started = false;
    // Esperar a que acabe de recuperarse la sesión (o el traspaso a la app instalada): quizá ya
    // hay sesión y no hace falta pedir nada.
    void Promise.resolve(whenSessionRestored()).then(async () => {
      const { isAuthenticated, userName } = useAppStore.getState();
      if (cancelled || (isAuthenticated && userName)) return;
      started = true;
      // Si el botón de la llave ya ha pedido el reto (o va de camino), se usa ese en vez de pedir otro.
      const ceremony = await takePendingPasskeyCeremony();
      const signedIn = await latest.current.passkeySignIn({ automatic: true, ceremony });
      if (signedIn) latest.current.onSignedIn?.();
      else replenishPasskeyCeremony();
    });
    return () => {
      cancelled = true;
      // Si aún no se había abierto, que pueda abrirse cuando la pantalla vuelva a mostrarse.
      if (!started) tried.current = false;
    };
  }, [active]);
}

/**
 * Ofrece las llaves de acceso en el autocompletado del campo de email (mediación condicional), en
 * los dispositivos donde no se abren solas: por ejemplo, una llave sincronizada desde otro.
 * Devuelve una función para cancelarla antes de pedir la llave con el botón (el navegador solo
 * admite una petición a la vez).
 *
 * @param active el formulario de entrar está a la vista
 */
export function useConditionalPasskey(
  active: boolean,
  onSignedIn?: () => void,
  options: SignInOptions = {},
): () => void {
  const passkeySignIn = usePasskeySignIn(options);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef({ passkeySignIn, onSignedIn });
  useEffect(() => {
    latest.current = { passkeySignIn, onSignedIn };
  });

  useEffect(() => {
    if (!active || opensAutomatically()) return;
    const current = new AbortController();
    controller.current = current;
    void conditionalPasskeysAvailable().then(async (available) => {
      if (!available || current.signal.aborted) return;
      // Comparte el reto con el botón de la llave (sin gastarlo) en vez de pedir otro.
      const ceremony = await peekPasskeyCeremony();
      if (current.signal.aborted) return;
      const ok = await latest.current.passkeySignIn({
        conditional: true,
        signal: current.signal,
        ceremony,
      });
      // Si firmó (o falló al enviarlo) ese reto ya no vale para otro intento; si solo la cancelaron,
      // no se ha usado y el botón puede seguir con él.
      if (ceremony && !current.signal.aborted) discardPasskeyCeremony(ceremony);
      if (ok) latest.current.onSignedIn?.();
    });
    return () => current.abort();
  }, [active]);

  return () => controller.current?.abort();
}

/**
 * Tiene un reto del servidor listo mientras `active`, para pedir la llave sin esperar a la red:
 * Safari solo abre Face ID si se pide en el mismo toque. `take` lo gasta (uno por intento) y pide
 * otro. El reto se comparte con la apertura automática (`services/passkeyCeremony`).
 */
function usePrefetchedCeremony(active: boolean) {
  useEffect(() => {
    if (!active) return;
    return holdPasskeyCeremony();
  }, [active]);

  return useCallback((): PasskeyCeremony | undefined => takeReadyPasskeyCeremony(), []);
}

/**
 * El botón de la llave: pide el reto en cuanto se ve, para que al tocarlo Face ID o la huella se
 * abran en ese mismo toque. Mientras espera, tocarlo otra vez la cancela.
 *
 * @param active el botón está a la vista
 */
export function usePasskeyButton(active: boolean, options: SignInOptions = {}) {
  const passkeySignIn = usePasskeySignIn(options);
  const takeCeremony = usePrefetchedCeremony(active);
  const running = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async (): Promise<boolean> => {
    if (running.current) {
      running.current.abort(new DOMException('Cancelada', 'AbortError'));
      return false;
    }
    const ceremony = takeCeremony();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    try {
      return await passkeySignIn({ ceremony, signal: controller.signal });
    } finally {
      running.current = null;
      setBusy(false);
    }
  };

  return { busy, signIn };
}
