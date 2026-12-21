/** Calculadora de premios de una porra. Los importes, en céntimos. */
import { request } from '../http';

export interface PrizesConfig {
  /** Lo que pone cada persona en cada pago. */
  feeCents: number;
  /** Jornadas que cubre cada pago; null si se paga una vez por toda la competición. */
  roundsPerPayment: number | null;
  /** Primera jornada con premio; null, desde el principio. */
  fromRound: string | null;
  /** Última jornada con premio; null, hasta el final. */
  toRound: string | null;
  /** Parte del bote (%) que se reparte jornada a jornada; el resto, al acabar cada pago. */
  roundPercent: number;
  /** Porcentaje del premio de cada puesto; suman 100. */
  shares: number[];
  /** Quién no pone dinero, por la primera jornada del pago desde el que deja de hacerlo. */
  excluded?: Record<string, string[]>;
}

/** `config` es null mientras quien administra no haya puesto los premios. */
export interface LeaguePrizes {
  config: PrizesConfig | null;
}

const path = (groupId: number | string) => `/groups/${groupId}/prizes`;

export const fetchLeaguePrizes = (groupId: number | string) => request<LeaguePrizes>(path(groupId));

export const saveLeaguePrizes = (groupId: number | string, config: PrizesConfig) =>
  request<LeaguePrizes>(path(groupId), {
    method: 'PUT',
    json: config,
    fallbackError: 'No se pudieron guardar los premios',
  });

export const removeLeaguePrizes = (groupId: number | string) =>
  request<void>(path(groupId), {
    method: 'DELETE',
    fallbackError: 'No se pudieron quitar los premios',
  });
