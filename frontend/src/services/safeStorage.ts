/**
 * `localStorage` que nunca lanza. Con el almacenamiento bloqueado o lleno, lo que no se puede guardar
 * se queda en memoria hasta cerrar la página, así que la app arranca y se puede entrar igual.
 */
const memory = new Map<string, string>();
let changed = () => {};

/** Avisa (a un solo sitio) cuando algo se queda en memoria o deja de estarlo. */
export const onMemoryChange = (listener: () => void) => {
  changed = listener;
  return () => {
    changed = () => {};
  };
};
/** Hay borradores que se perderán al cerrar la app. */
export const hasUnkeptDrafts = () => [...memory.keys()].some((key) => key.startsWith('draft_'));

/** El almacenamiento del navegador, o null si está bloqueado (solo leer la propiedad ya lanza). */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const safeLocal = {
  getItem(key: string): string | null {
    // Lo que está en memoria es más nuevo que lo guardado: no cupo.
    const pending = memory.get(key);
    if (pending !== undefined) return pending;
    try {
      return browserStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      const storage = browserStorage();
      if (storage) {
        storage.setItem(key, value);
        if (memory.delete(key)) changed();
        return;
      }
    } catch {
      /* lleno o bloqueado: a memoria */
    }
    memory.set(key, value);
    changed();
  },
  removeItem(key: string): void {
    if (memory.delete(key)) changed();
    try {
      browserStorage()?.removeItem(key);
    } catch {
      /* bloqueado: no había nada que borrar */
    }
  },
  keys(): string[] {
    const keys = new Set(memory.keys());
    try {
      const storage = browserStorage();
      for (let i = 0; i < (storage?.length ?? 0); i++) {
        const key = storage?.key(i);
        if (key) keys.add(key);
      }
    } catch {
      /* bloqueado */
    }
    return [...keys];
  },
};
