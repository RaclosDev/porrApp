/** Dónde se sirve la web en estas pruebas. `E2E_PORT` permite pasar varias copias a la vez. */
export const E2E_PORT = process.env.E2E_PORT ?? '4173';
export const ORIGIN = `http://127.0.0.1:${E2E_PORT}`;
