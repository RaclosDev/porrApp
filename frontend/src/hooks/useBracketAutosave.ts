import { useEffect, useRef, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useOnline } from '../services/connection';
import {
  baseOf,
  draftInFlight,
  knownSavedAt,
  onBracketMerged,
  ownDraft,
  resendBracket,
  savedElsewhere,
  submitBracket,
  wentOffline,
  type BracketDraft,
  type BracketDraftKind,
} from '../services/pendingDrafts';
import type { PredictionData } from '../types/api';
import { chosenNow } from '../utils/chosenAt';
import { draftKey, readJsonDraft, removeDraft, writeDraft } from '../utils/drafts';
import { errorMessage } from '../utils/errors';
import { savePace } from '../utils/savePace';
import { pickTimes, type KnockoutDraft } from '../utils/knockoutDraw';

/** Lo justo para juntar un doble toque: se nota como al momento. */
const SAVE_DELAY_MS = 100;
/** Con muchos cambios en un minuto, los seguidos se envían juntos. */
const BUSY_DELAY_MS = 600;
const FREE_SAVES = 12;

/** Lo elegido sin red se cerró antes de enviarse. */
export const CLOSED_TEXT = 'Tus últimos cambios no se guardaron: ya estaba cerrado.';

/** Un cruce o un grupo ha empezado con cambios sin guardar. */
const KEPT_TEXT = 'Ya ha empezado: ahí se queda lo que tenías guardado.';
const LOST_TEXT = 'Ya ha empezado: ese cambio no se guardó.';

interface AutosaveInput {
  kind: BracketDraftKind;
  groupId: string;
  user: string;
  /** Sube con cada cambio de la persona; a cero no hay nada que guardar. */
  revision: number;
  /** Se puede cambiar y guardar. */
  enabled: boolean;
  /** Lo que se envía; null si aún falta algo por elegir. */
  data: PredictionData | null;
  /** Lo que hay guardado en el servidor. */
  saved: Partial<PredictionData> | null | undefined;
  /** Lo elegido, para volver a pintarlo desde el borrador. */
  picks: object;
  /** Mensaje si el servidor no explica el fallo. */
  failText?: string;
}

/** Espera a que acabe un envío del borrador que ya estaba en camino al abrir la pantalla. */
export function useDraftSettled(kind: BracketDraftKind, groupId: string, user: string): boolean {
  const key = draftKey(kind, groupId, user);
  const [settled, setSettled] = useState(() => !draftInFlight(key));
  useEffect(() => {
    if (settled) return;
    let active = true;
    const done = () => {
      if (active) setSettled(true);
    };
    const flight = draftInFlight(key);
    if (flight) flight.then(done, done);
    else done();
    return () => {
      active = false;
    };
  }, [key, settled]);
  return settled;
}

/**
 * Sube cuando vuelve la red con algo sin enviar: el borrador se envía después de mirar qué hay en el
 * servidor y la pantalla, con este número en su `key`, se abre otra vez con el resultado. También al abrirla
 * o volver a ella si se guardó desde otro dispositivo: se guardó junto con lo de allí.
 */
export function useReconnections(kind: BracketDraftKind, groupId: string, user: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    const unsent = () => Boolean(readJsonDraft(kind, groupId, user));
    const again = () => setCount((value) => value + 1);
    const look = () => {
      if (document.hidden || unsent() || !onlineManager.isOnline()) return;
      savedElsewhere(kind, groupId).then(
        (changed) => {
          if (active && changed && !unsent()) again();
        },
        () => undefined,
      );
    };
    look();
    document.addEventListener('visibilitychange', look);
    const stop = onlineManager.subscribe((online) => {
      if (!online) return;
      if (!unsent()) return look();
      resendBracket(kind, groupId, user);
      again();
    });
    const stopMerges = onBracketMerged((key) => {
      if (key === draftKey(kind, groupId, user)) again();
    });
    return () => {
      active = false;
      stopMerges();
      document.removeEventListener('visibilitychange', look);
      stop();
    };
  }, [kind, groupId, user]);
  return count;
}

/**
 * Guardado automático de un cuadro. Cada cambio queda antes en un borrador del dispositivo: sin red se ve
 * «Sin enviar» y sale solo al volver la conexión, también con la pantalla o la app cerradas
 * (`services/pendingDrafts`).
 */
export function useBracketAutosave({
  kind,
  groupId,
  user,
  revision,
  enabled,
  data,
  saved,
  picks,
  failText = 'No se pudo guardar la predicción',
}: AutosaveInput) {
  const online = useOnline();
  const [pace] = useState(() => savePace(FREE_SAVES));
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<{ sent: string; text: string } | null>(null);
  const [lastSaved, setLastSaved] = useState<PredictionData | null>(null);

  const fingerprint = data && JSON.stringify(data);
  const dirty =
    enabled &&
    revision > 0 &&
    (!data || !lastSaved || baseOf(kind, data) !== baseOf(kind, lastSaved));
  // De lo que se envió: con otros cruces u otra elección ya no vale.
  const attempted = `${revision}:${fingerprint}`;
  const failed = error?.sent === attempted;

  useEffect(() => ownDraft(draftKey(kind, groupId, user)), [kind, groupId, user]);

  const base = baseOf(kind, lastSaved ?? saved);
  const content = JSON.stringify(picks);
  useEffect(() => {
    if (!revision || !enabled) return;
    if (!dirty) {
      removeDraft(kind, groupId, user);
      return;
    }
    // La base es la de cuando se empezó a cambiar: si luego llega algo de otro dispositivo, se nota.
    const draft = readJsonDraft(kind, groupId, user) as BracketDraft | undefined;
    const next = JSON.parse(content) as object;
    const nextData = fingerprint && (JSON.parse(fingerprint) as PredictionData);
    // Reabrir la pantalla con el mismo borrador no es volver a elegir: conserva su hora.
    const same = draft?.data && nextData && baseOf(kind, draft.data) === baseOf(kind, nextData);
    const known = draft?.base ?? base;
    let times = {};
    if (kind === 'knockout') {
      const [picksBefore, gamesBefore] = JSON.parse(known) as [
        KnockoutDraft['picks'],
        KnockoutDraft['games'],
      ];
      const before = (draft as KnockoutDraft | undefined) ?? {
        picks: picksBefore,
        games: gamesBefore,
      };
      const { picks, games } = next as KnockoutDraft;
      times = { times: pickTimes(before, picks, games) };
    }
    writeDraft(kind, groupId, user, {
      base: known,
      baseAt: draft ? draft.baseAt : knownSavedAt(groupId),
      sent: draft?.sent,
      stored: draft?.stored,
      ...(same ? { at: draft.at, device: draft.device } : chosenNow()),
      ...next,
      ...times,
      data: nextData,
    });
  }, [kind, groupId, user, revision, enabled, dirty, base, content, fingerprint]);

  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
  });
  useEffect(() => {
    if (!dirty || !fingerprint || busy || failed || !online) return;
    const timer = window.setTimeout(
      () => {
        const sending = latest.current;
        if (!sending) return;
        pace.sent();
        setBusy(true);
        // Guardado en cuanto se confirma: al releerlo ya puede traer lo de otro dispositivo, y seguir dándolo por
        // pendiente lo tomaría por algo que se ha cambiado aquí.
        submitBracket(kind, groupId, user, sending, () => {
          setLastSaved(sending);
          setError(null);
        })
          .catch((reason: unknown) => {
            if (!wentOffline(reason))
              setError({ sent: attempted, text: errorMessage(reason, failText) });
          })
          .finally(() => setBusy(false));
      },
      pace.calm() ? SAVE_DELAY_MS : BUSY_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [
    kind,
    groupId,
    user,
    attempted,
    attempt,
    dirty,
    fingerprint,
    busy,
    failed,
    online,
    failText,
    pace,
  ]);

  // Un fallo de antes del corte se vuelve a intentar al recuperar la red.
  const [wasOnline, setWasOnline] = useState(online);
  if (wasOnline !== online) {
    setWasOnline(online);
    if (online) setError(null);
  }

  const waiting = dirty && fingerprint !== null;
  const status: 'saving' | 'saved' | 'unsent' | null = waiting
    ? online && !failed
      ? 'saving'
      : 'unsent'
    : revision > 0 && fingerprint !== null
      ? 'saved'
      : null;

  return {
    status,
    /** Por qué no se ha podido guardar, si no es por falta de red. */
    error: failed && online ? error.text : '',
    retry: () => {
      setError(null);
      setAttempt((value) => value + 1);
    },
  };
}

interface ClosedParts {
  kind: BracketDraftKind;
  groupId: string;
  user: string;
  /** Hay cambios en la pantalla. */
  active: boolean;
  /** Ya no se puede cambiar nada. */
  closed: boolean;
  /** Vuelve a lo guardado. */
  restore: () => void;
  /** Vuelve a lo guardado solo en lo que ha empezado; null si no hay nada que reponer. */
  keep: (draft: BracketDraft) => { touched: boolean; lost: boolean } | null;
}

/** Lo que empieza con cambios sin guardar vuelve a lo guardado; los demás cambios siguen y se envían. */
export function useClosedParts({
  kind,
  groupId,
  user,
  active,
  closed,
  restore,
  keep,
}: ClosedParts) {
  useEffect(() => {
    if (!active) return;
    const draft = readJsonDraft(kind, groupId, user) as BracketDraft | undefined;
    // Un envío en camino aún puede haber llegado a tiempo: al acabar cambia el estado y se mira otra vez.
    if (!draft || draftInFlight(draftKey(kind, groupId, user))) return;
    if (closed) {
      removeDraft(kind, groupId, user);
      restore();
      toast.error(CLOSED_TEXT, { id: `closed-${groupId}` });
      return;
    }
    const kept = keep(draft);
    if (kept?.touched) toast(kept.lost ? LOST_TEXT : KEPT_TEXT, { id: 'closed-part' });
  });
}
