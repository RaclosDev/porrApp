/** Calculadora de premios de una porra. Los importes, en céntimos. */
import { request } from '../http';

/** Cuota, tamaño de pago y reparto de los pagos anteriores al cambio, hasta `through`, su última jornada. */
export interface PaidTerms extends Pick<
  PrizesConfig,
  'feeCents' | 'roundsPerPayment' | 'roundPercent' | 'shares'
> {
  /** Solo en un pago adelantado que ya se jugó: su primera jornada. Sin ella, valen desde los anteriores. */
  from?: string | null;
  /** Vacía si la liga no va por jornadas. */
  through: string;
}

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
  /** Lo que valía en los pagos anteriores al que estaba en curso cuando se cambió, del más antiguo al más nuevo. */
  previous?: PaidTerms[] | null;
  /** Cada uno lleva un saldo y cada jornada se le descuenta la cuota; sin él, se marca quién ha pagado. */
  wallet?: Wallet | null;
}

/** Saldo de cada persona en una liga que se paga por jornadas. */
export interface Wallet {
  /** Primera jornada que se descuenta; null, desde el principio. */
  from: string | null;
  /** Lo que se gana se suma al saldo; si no, se paga aparte. */
  prizesToWallet: boolean;
  /** Quien no tiene para la jornada no entra en su bote; si no, juega y lo debe. */
  mustHaveFunds: boolean;
  /** Lo ganado antes de `from` pasa al saldo. */
  carryPrizes: boolean;
  /** Lo que ya había puesto cada uno en el pago que estaba en curso al empezar con el saldo. */
  opening: { cents: number; keys: string[] } | null;
}

/** Dinero apuntado en el saldo de una persona: lo que ha puesto o, en negativo, lo que se le ha pagado. */
export interface CashMove {
  id: number;
  key: string;
  cents: number;
  at: string;
}

/** Quien se fue de la liga: sigue contando en los pagos que ya habían acabado. */
export interface PrizeLeaver {
  key: string;
  name: string;
  joinedAt?: string | null;
  unpaidSince?: string | null;
  paidSince?: string | null;
  unpaidBefore?: string | null;
  /** Sus puntos en cada jornada ya acabada al irse; con la clave vacía, los de la general si había terminado la liga. */
  points: Record<string, number>;
}

/** `config` es null mientras quien administra no haya puesto los premios. */
export interface LeaguePrizes {
  config: PrizesConfig | null;
  /** Cambia con cada guardado; al guardar dice sobre qué se ha escrito. */
  version: number;
  /** Del último al primero en irse. */
  leavers?: PrizeLeaver[];
  /** Del primero al último. */
  moves?: CashMove[];
}

const path = (groupId: number | string) => `/groups/${groupId}/prizes`;

export const fetchLeaguePrizes = (groupId: number | string) => request<LeaguePrizes>(path(groupId));

/** Falla con un 409 si otra persona ha guardado después de `version`. */
export const saveLeaguePrizes = (groupId: number | string, config: PrizesConfig, version: number) =>
  request<LeaguePrizes>(`${path(groupId)}?version=${version}&wallet=true`, {
    method: 'PUT',
    json: config,
    fallbackError: 'No se pudieron guardar los premios',
  });

export const removeLeaguePrizes = (groupId: number | string) =>
  request<void>(path(groupId), {
    method: 'DELETE',
    fallbackError: 'No se pudieron quitar los premios',
  });

/** `requestId`, uno por apunte: repetir el envío no lo duplica. */
export const addCashMove = (
  groupId: number | string,
  move: { key: string; cents: number; requestId: string },
) =>
  request<LeaguePrizes>(`${path(groupId)}/moves`, {
    method: 'POST',
    json: move,
    fallbackError: 'No se pudo apuntar el dinero',
  });

export const removeCashMove = (groupId: number | string, moveId: number) =>
  request<LeaguePrizes>(`${path(groupId)}/moves/${moveId}`, {
    method: 'DELETE',
    fallbackError: 'No se pudo quitar el apunte',
  });
