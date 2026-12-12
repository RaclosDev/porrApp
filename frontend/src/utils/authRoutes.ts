/**
 * «Crear mi liga»: la misma puerta que «Iniciar sesión» (entra o crea la cuenta) y, al entrar, directo
 * a crear la liga. /registro sigue abriendo esa puerta para los enlaces antiguos.
 */
export const SIGNUP_TO_CREATE_LEAGUE = `/login?redirect=${encodeURIComponent('/crear-liga')}`;
