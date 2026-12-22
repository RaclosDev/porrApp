/**
 * Rastro en localStorage de que este dispositivo tiene sesión. No guarda nada secreto: el
 * access token vive en memoria (api.ts) y el refresh token en una cookie HttpOnly.
 */
import { safeLocal } from './safeStorage';

/** JWT de 7 días que guardaba la versión anterior a la v5. Ya no vale: api.ts solo lo borra. */
export const LEGACY_TOKEN_KEY = 'token';
export const SESSION_HINT_KEY = 'has_session';
/** Identificador no secreto de un cambio de cuenta/cierre; renovar el token no lo cambia. */
export const SESSION_REVISION_KEY = 'session_revision';
/** Clase de la liga activa del arranque anterior (`leagueKindHint`); se borra al cerrar la sesión. */
export const LEAGUE_HINT_KEY = 'activeLeagueKind';

/** Si este dispositivo tenía sesión al cargar (aún sin comprobar con el servidor). */
export function hasStoredSession(): boolean {
  return safeLocal.getItem(SESSION_HINT_KEY) !== null;
}
