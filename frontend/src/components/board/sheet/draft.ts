import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardEntry, BoardValue } from '../../../services/endpoints/board';
import { isSingleShot } from '../boardFormat';
import type { EntryInputProps, KeptForms, SheetForm } from './sheetTypes';

/** Lo que la hoja sabe de sus formularios: cuáles tienen algo escrito sin guardar. */
export function useDrafts(kept?: KeptForms) {
  const [pending, setPending] = useState<Partial<Record<SheetForm, boolean>>>(() => ({
    entry: !!kept?.read('entry'),
    edit: !!kept?.read('edit'),
    points: !!kept?.read('points'),
  }));
  const on = useMemo(() => {
    const from = (source: SheetForm) => (written: boolean) =>
      setPending((now) => (!!now[source] === written ? now : { ...now, [source]: written }));
    return {
      entry: from('entry'),
      edit: from('edit'),
      points: from('points'),
      fields: from('fields'),
    };
  }, []);
  return { pending, on };
}

/** La clave de un formulario: con algo escrito sigue siendo el mismo aunque lo guardado cambie por debajo. */
export function useFormKey(written: boolean | undefined, key: string) {
  const [current, setCurrent] = useState(key);
  if (!written && current !== key) setCurrent(key);
  return current;
}

/** Lo escrito como texto que se compara: sin huecos y en orden, dos formularios iguales dan lo mismo. */
function compact(value: unknown): unknown {
  if (typeof value === 'string') return value.trim().replace(/^-$/, '') || undefined;
  if (value === null || typeof value !== 'object') return value ?? undefined;
  const own = Object.entries(value)
    .map(([key, item]) => [key, compact(item)] as const)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return own.length > 0 ? Object.fromEntries(own) : undefined;
}
const asText = (content: unknown) => JSON.stringify(compact(content)) ?? '';

/** Lo que quedó a medias en un formulario; una corrección, solo si es del mismo apunte. */
export function keptForm(kept: KeptForms | undefined, form: SheetForm, editing?: BoardEntry) {
  const before = kept?.read(form);
  return form === 'edit' && before?.editing?.id !== editing?.id ? undefined : before;
}

/** El formulario de apuntar o el de corregir, que es el único que se cierra solo al guardar. */
const formOf = ({ onDone }: EntryInputProps): SheetForm => (onDone ? 'edit' : 'entry');

/** Lo que había a medias al apuntar o corregir. */
export const keptEntry = (props: EntryInputProps) =>
  keptForm(props.actions.kept, formOf(props), props.editing);

/** Un apunte guardado, para saber si ha cambiado. */
export const entryKey = (entry: BoardEntry | undefined) =>
  entry
    ? asText({ id: entry.id, ...Object.fromEntries(entry.values.map((v) => [`s${v.sideId}`, v])) })
    : '';

interface DraftOptions {
  /** Dónde se guarda lo escrito mientras no se envía, y con qué nombre. */
  kept?: KeptForms;
  form: SheetForm;
  /** Lo que hace falta para volver a poner lo escrito, si no basta con `content`. */
  value?: unknown;
  since?: number;
  editing?: BoardEntry;
  /** Lo que hay en las casillas. */
  content: unknown;
  /** Lo guardado ahora mismo; si cambia mientras se escribe, se avisa. */
  saved?: string;
  /** Lo escrito es justo lo que ya está guardado. */
  same: boolean;
  /** Ya no se puede guardar. */
  closed?: boolean;
  /** Con un envío en vuelo, lo que cambia puede ser lo propio. */
  busy: boolean;
  closedText: string;
  onDraft?: (written: boolean) => void;
}

/**
 * Lo escrito sin guardar en un formulario de la hoja: se lo dice a la hoja, que no lo desmonta mientras lo haya,
 * y da el aviso si otro ha guardado antes.
 */
export function useDraft(options: DraftOptions) {
  const { content, saved = '', same, closed = false, busy, closedText, onDraft } = options;
  const { kept, form, value = content, since, editing } = options;
  const now = asText(content);
  const [before] = useState(() => keptForm(kept, form, editing));
  const [base, setBase] = useState(before?.base ?? now);
  const [startedWith] = useState(before?.saved ?? saved);
  const touched = now !== base;
  // Cerrado con lo mismo que se había escrito (la respuesta propia se perdió): no falta nada.
  const hidden = closed && same;
  const written = touched && !hidden;
  useEffect(() => {
    onDraft?.(written);
  }, [written, onDraft]);
  useEffect(() => () => onDraft?.(false), [onDraft]);
  const record = JSON.stringify({ value, base, saved: startedWith, since, editing });
  useEffect(() => kept?.write(form, written ? record : null), [kept, form, written, record]);

  let notice: string | null = null;
  if (written && !same) {
    if (closed) notice = busy ? null : closedText;
    else if (saved !== startedWith) {
      notice = 'Hay otro resultado guardado: esto es lo que escribiste.';
    }
  }
  return {
    touched,
    written,
    hidden,
    notice,
    /** Las casillas se dejan en blanco: ya no hay nada escrito. */
    done: () => setBase(''),
  };
}

/** Si un apunte dice lo mismo que se iba a guardar; lo que no se dice (`undefined`) no se compara. */
export const sameValues = (mine: BoardValue[], theirs: BoardValue[]) =>
  mine.length > 0 &&
  mine.every((value) => {
    const other = theirs.find((item) => item.sideId === value.sideId);
    const keys = new Set([...Object.keys(value.extras ?? {}), ...Object.keys(other?.extras ?? {})]);
    return (
      (value.points === undefined || (value.points ?? 0) === (other?.points ?? 0)) &&
      (value.won === undefined || value.won === !!other?.won) &&
      [...keys].every((key) => (value.extras?.[key] ?? 0) === (other?.extras?.[key] ?? 0))
    );
  });

/** `useDraft` para apuntar o corregir: `values` es lo que se guardaría. */
export function useEntryDraft(props: EntryInputProps, content: unknown, values: BoardValue[]) {
  const { match, actions, editing, closed, onDraft } = props;
  const count = match.entries.length;
  // Los apuntes que había al empezar a escribir: solo uno que llegue después puede ser el propio.
  const [since, setSince] = useState(() => keptEntry(props)?.since ?? count);
  const removed = !!editing && !match.entries.some((entry) => entry.id === editing.id);
  const saved = editing ?? (count > since ? match.entries[count - 1] : undefined);
  const draft = useDraft({
    kept: actions.kept,
    form: formOf(props),
    since,
    editing,
    content,
    saved: entryKey(editing),
    same: !!saved && !removed && sameValues(values, saved.values),
    closed,
    busy: actions.busy,
    closedText: removed
      ? 'Otro ha borrado este apunte: esto no está guardado.'
      : match.status !== 'PLAYING' && match.entries.length !== 1
        ? 'La partida ya ha acabado: esto no está guardado.'
        : isSingleShot(match.sheet, match.rules)
          ? 'Otro ya ha guardado el resultado: esto no está guardado.'
          : 'La partida ya está decidida: esto no está guardado.',
    onDraft,
  });
  if (!draft.touched && since !== count) setSince(count);
  // Casillas vacías, abiertas y a la vista: solo entonces puede volver a ellas una ronda que ha fallado.
  const free = useRef(false);
  useEffect(() => {
    free.current = !draft.touched && !closed;
    return () => {
      free.current = false;
    };
  }, [draft.touched, closed]);
  return {
    ...draft,
    /**
     * Envía una ronda y deja ya las casillas en blanco para la siguiente. Si falla, `restore` la devuelve a las
     * casillas; con el foco en ellas no, que lo que se teclee se juntaría con lo que vuelve.
     */
    send: (
      round: { number: number; values: BoardValue[] },
      clear: () => void,
      restore?: () => void,
    ) => {
      clear();
      return actions.send(round, () => {
        if (!restore || !free.current) return false;
        if (document.activeElement?.matches('.board-input input')) return false;
        free.current = false;
        restore();
        setSince(since);
        return true;
      });
    },
  };
}
