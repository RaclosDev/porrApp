/** Estado de un enlace a Jornadas que viene a predecir: la página baja al primer partido que falta. */
export const TO_PENDING = { toPending: true } as const;

export const wantsPending = (state: unknown): boolean =>
  (state as { toPending?: unknown } | null)?.toPending === true;
