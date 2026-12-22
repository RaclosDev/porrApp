/**
 * Si este dispositivo tiene una llave de acceso de PorrApp, sin dependencias: lo lee también la
 * cabecera de la portada, que no carga el código de la sesión hasta que hace falta.
 */
import { safeLocal } from '../services/safeStorage';

export const DEVICE_KEY = 'passkey_on_device';
/** Cancelaciones seguidas de la llave abierta sola tras las que se deja de abrir sola. */
const MAX_AUTO_CANCELS = 2;

/** En `state` del acceso: ya se pidió la llave al tocar «Iniciar sesión», no se vuelve a pedir. */
export const PASSKEY_TRIED_STATE = 'passkeyTried';

/**
 * Este dispositivo tiene una llave de acceso de PorrApp: se añadió o se entró con ella aquí. Así la
 * pantalla de acceso puede pedir Face ID o huella nada más abrirse, sin pulsar nada.
 */
export function shouldOpenPasskeyAutomatically(): boolean {
  if (typeof window === 'undefined') return false;
  const value = Number(safeLocal.getItem(DEVICE_KEY));
  // 1 = tiene llave; cada cancelación de la llave abierta sola suma uno.
  return value > 0 && value <= MAX_AUTO_CANCELS;
}

/** El navegador admite llaves y este dispositivo ya entró con una. */
export function quickPasskeyWanted(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    shouldOpenPasskeyAutomatically()
  );
}
