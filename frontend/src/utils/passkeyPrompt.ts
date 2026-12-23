/**
 * Aviso para añadir una llave de acceso: se pregunta una vez por cuenta y dispositivo. Cuenta como
 * respondido decir «Más tarde», añadir una llave o entrar con una (el dispositivo ya la tiene).
 */
import {
  finishPasskeyRegistration,
  startPasskeyRegistration,
  type PasskeySummary,
} from '../services/api';
import { createPasskey, deviceName } from './webauthn';

const ANSWERED_PREFIX = 'passkey_prompt_answered:';
import { DEVICE_KEY, shouldOpenPasskeyAutomatically } from './passkeyDevice';
import { safeLocal } from '../services/safeStorage';

export { shouldOpenPasskeyAutomatically };

/** Este dispositivo ya entró o añadió una llave: el botón de la llave va el primero. */
export function deviceHasPasskey(): boolean {
  return Number(safeLocal.getItem(DEVICE_KEY)) > 0;
}

export function markDeviceHasPasskey(): void {
  safeLocal.setItem(DEVICE_KEY, '1');
}

/**
 * Cerraron la llave que se abrió sola: quizá prefieren otra forma de entrar, o la llave ya no
 * existe. Tras varias seguidas deja de abrirse sola hasta que vuelvan a entrar con una llave.
 */
export function notePasskeyAutoCancel(): void {
  const value = Number(safeLocal.getItem(DEVICE_KEY));
  if (value > 0) safeLocal.setItem(DEVICE_KEY, String(value + 1));
}

export function passkeyPromptAnswered(userId: string): boolean {
  return safeLocal.getItem(ANSWERED_PREFIX + userId) !== null;
}

export function markPasskeyPromptAnswered(userId: string | number | null | undefined): void {
  if (userId) safeLocal.setItem(ANSWERED_PREFIX + userId, '1');
}

const SINCE_PREFIX = 'passkey_prompt_since:';

/**
 * El primer día en este dispositivo no se ofrece: antes hay que ver la liga y predecir algo. Apunta
 * ese día y dice si hoy ya es otro.
 */
export function passkeyPromptRipe(userId: string, today = new Date().toDateString()): boolean {
  const since = safeLocal.getItem(SINCE_PREFIX + userId);
  if (since === null) safeLocal.setItem(SINCE_PREFIX + userId, today);
  return since !== null && since !== today;
}

/** El dispositivo tiene Face ID, Touch ID, huella o Windows Hello para guardar una llave. */
export async function platformPasskeyAvailable(): Promise<boolean> {
  try {
    return (
      (await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.()) === true
    );
  } catch {
    return false;
  }
}

/** Crea una llave en este dispositivo y la guarda en la cuenta con el nombre del dispositivo. */
export async function addPasskeyOnThisDevice(): Promise<PasskeySummary> {
  const { requestId, options } = await startPasskeyRegistration();
  const credential = await createPasskey(options);
  const saved = await finishPasskeyRegistration(requestId, credential, deviceName());
  markDeviceHasPasskey();
  return saved;
}

/** El dispositivo ya tenía una llave de esta cuenta: el navegador se niega a crear otra. */
export function isDuplicatePasskey(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'InvalidStateError';
}
