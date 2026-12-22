/**
 * Mensaje de un error capturado (`catch` recibe `unknown`), o el texto por defecto. Los del navegador
 * (DOMException: llaves de acceso, portapapeles…) vienen en inglés y son técnicos: no se enseñan.
 */
export const errorMessage = (err: unknown, fallback: string): string =>
  (err instanceof Error && !(err instanceof DOMException) && err.message) || fallback;
