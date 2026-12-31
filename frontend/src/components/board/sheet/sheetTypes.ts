import type {
  BoardEntry,
  BoardMatch,
  BoardSide,
  BoardValue,
} from '../../../services/endpoints/board';

/** De dónde sale lo escrito: apuntar lo siguiente, corregir uno de la lista, repartir puntos, los datos extra o
 * las rondas enviadas que no han llegado. */
export type SheetForm = 'entry' | 'edit' | 'points' | 'fields' | 'unsent';

/** Lo que había a medias en un formulario de la hoja. */
export interface KeptForm {
  value: unknown;
  /** Cómo estaba el formulario sin tocar y lo que había guardado al empezar a escribir. */
  base: string;
  saved: string;
  /** Los apuntes que había al empezar y, si se corregía uno, cuál. */
  since?: number;
  editing?: BoardEntry;
}

/** Lo escrito sin guardar, en el dispositivo: si la sesión caduca o se sale de la hoja, sigue ahí al volver. */
export interface KeptForms {
  read: (form: SheetForm) => KeptForm | undefined;
  /** `text` es un `KeptForm` en JSON; `null` lo borra. */
  write: (form: SheetForm, text: string | null) => void;
}

/** Acciones de la hoja; sin ellas, la hoja es de solo lectura (quien mira sin cuenta). */
export interface SheetActions {
  busy: boolean;
  /** Rondas propias de camino: van en fila, así que se puede apuntar la siguiente. */
  adding?: number;
  kept?: KeptForms;
  /** `seen`: los apuntes que tenía delante quien escribe; si ya hay más, no se guarda. `id`: la clave del envío. */
  add: (values: BoardValue[], seen?: number, id?: string) => Promise<boolean>;
  edit: (entryId: number, values: BoardValue[]) => Promise<boolean>;
  remove: (entryId: number) => Promise<boolean>;
  /** Con los puntos de liga a mano, los que se lleva cada lado; resuelve false si no se ha podido terminar. */
  finish: (points?: Record<number, number>) => Promise<boolean> | void;
  /** Gana ese lado diga lo que diga el marcador: un desempate o una victoria directa. */
  settle: (winner: number) => Promise<boolean>;
  reopen: () => void;
  rematch: () => void;
  newGame: () => void;
  share: () => void;
  /** Copia el enlace para mirar; resuelve true si se ha copiado. */
  watchLink: () => Promise<boolean> | void;
  deleteMatch: () => void;
  /** Anota los datos extra tocados, y solo esos: salen con `saveFields` o con lo siguiente que se envíe. */
  draftFields: (
    fields: Record<string, string>,
    sideFields: Record<number, Record<string, string>>,
  ) => void;
  /** Envía lo anotado, si hay algo; resuelve true cuando la partida ya lo tiene. */
  saveFields: () => Promise<boolean> | void;
  regroup?: () => void;
  /** Terminar la noche en la que se ha jugado, si sigue abierta. */
  endNight?: () => void;
}

/** Lo que añade la hoja para apuntar rondas en fila (`useUnsentRounds`). */
export interface RoundActions extends SheetActions {
  /** Envía una ronda; si falla, queda a la vista salvo que `takeBack` la devuelva a las casillas. */
  send: (
    round: { number: number; values: BoardValue[] },
    takeBack: () => boolean,
  ) => Promise<boolean>;
  /** El formulario abierto envuelve también los reintentos: lo que llegue es propio. */
  follow: (track: (send: () => Promise<boolean>) => Promise<boolean>) => () => void;
}

/** Hay algo enviándose que no son rondas nuevas: hasta que conteste no se apunta. */
export const othersBusy = ({ busy, adding }: SheetActions) => busy && !adding;

/** Lo que necesita cualquier parte de la hoja: la partida, el nombre de cada lado y qué se puede hacer. */
export interface SheetPartProps {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions: SheetActions;
}

export interface EntryInputProps extends SheetPartProps {
  actions: RoundActions;
  /** Si se corrige un apunte, sus valores; si no, se apunta uno nuevo. */
  editing?: BoardEntry;
  onDone?: () => void;
  /** Hay algo escrito sin guardar: la hoja lo conserva aunque otro cierre la partida y pregunta antes de cerrarla. */
  onDraft?: (pending: boolean) => void;
  /** Otro ya ha guardado el resultado: lo escrito se ve, pero no se puede guardar. */
  closed?: boolean;
  /** «Gana el juego» apuntado de un toque: quién se lo lleva y qué apunte hace, para ofrecer deshacerlo. */
  onInstantWin?: (name: string, entry: number) => void;
}
