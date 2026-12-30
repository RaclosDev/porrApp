const WINDOW_MS = 60_000;

/** Ritmo de un guardado automático. */
export interface SavePace {
  /** Sale un envío. */
  sent: () => void;
  /** Se llevan pocos en el último minuto: el siguiente puede salir sin esperar. */
  calm: () => boolean;
}

/**
 * Lo que se toca se envía al momento; solo quien lleva ya `free` envíos en un minuto pasa a agruparlos, para no
 * agotar el límite de peticiones del servidor (120 por minuto).
 */
export function savePace(free: number): SavePace {
  let times: number[] = [];
  return {
    sent: () => {
      times.push(Date.now());
    },
    calm: () => {
      const since = Date.now() - WINDOW_MS;
      times = times.filter((time) => time > since);
      return times.length < free;
    },
  };
}
