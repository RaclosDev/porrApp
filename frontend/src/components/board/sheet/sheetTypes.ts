import type {
  BoardEntry,
  BoardMatch,
  BoardSide,
  BoardValue,
} from '../../../services/endpoints/board';

/** Acciones de la hoja; sin ellas, la hoja es de solo lectura (quien mira sin cuenta). */
export interface SheetActions {
  busy: boolean;
  add: (values: BoardValue[]) => Promise<boolean>;
  edit: (entryId: number, values: BoardValue[]) => Promise<boolean>;
  remove: (entryId: number) => Promise<boolean>;
  /** Deshace el último apunte si sigue siendo el de ese número (con la versión al día de la partida). */
  removeLast?: (entryNumber: number) => Promise<boolean>;
  /** Con los puntos de liga a mano, los que se lleva cada lado. */
  finish: (points?: Record<number, number>) => void;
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
}

/** Lo que necesita cualquier parte de la hoja: la partida, el nombre de cada lado y qué se puede hacer. */
export interface SheetPartProps {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions: SheetActions;
}

export interface EntryInputProps extends SheetPartProps {
  /** Si se corrige un apunte, sus valores; si no, se apunta uno nuevo. */
  editing?: BoardEntry;
  onDone?: () => void;
  /** «Gana el juego» apuntado de un toque: quién se lo lleva, para ofrecer deshacerlo. */
  onInstantWin?: (name: string) => void;
}
