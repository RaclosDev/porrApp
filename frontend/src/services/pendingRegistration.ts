/**
 * Email al que se acaba de mandar el código de registro. Salir a mirar el correo puede hacer que el
 * móvil cierre la página: al volver se sigue en el paso del código. La contraseña no se guarda.
 */
const KEY = 'porrapp:registro-pendiente';
/** Lo que vale el código en el servidor (`PasswordAuthService.CODE_TTL`). */
const CODE_TTL_MS = 15 * 60 * 1000;

export function rememberPendingRegistration(email: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ email, at: Date.now() }));
  } catch {
    // Sin almacenamiento, el paso del código dura lo que dure la página.
  }
}

export function forgetPendingRegistration(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nada que borrar.
  }
}

/** El email pendiente de código, o null si no hay o el código ya ha caducado. */
export function pendingRegistrationEmail(): string | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as {
      email?: unknown;
      at?: unknown;
    } | null;
    if (typeof saved?.email !== 'string' || typeof saved.at !== 'number') return null;
    return Date.now() - saved.at < CODE_TTL_MS ? saved.email : null;
  } catch {
    return null;
  }
}
