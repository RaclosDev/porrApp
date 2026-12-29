import PaperLoading from './PaperLoading';
import DialogBackdrop from './DialogBackdrop';
import { useRef, useState } from 'react';
import type { Group } from '../types/api';
import { useQuery } from '@tanstack/react-query';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { fetchGroup, fetchLeagueScoring } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import { errorMessage } from '../utils/errors';
import RulesTabs, { type RulesTab } from './league/RulesTabs';
import { describeLockOffset, seasonLockText } from './groups/custom/lockModes';
import ScoringRulesPanel from './league/ScoringRulesPanel';

/** Quién se cierra y, según haya margen o no, cuándo. */
const LOCK_TEXT: Record<string, [string, string, string]> = {
  PER_MATCH: ['Cada partido se cierra', 'al empezar', 'antes de empezar'],
  PER_DAY: [
    'Los partidos de cada día se cierran',
    'con el primero del día',
    'antes del primero del día',
  ],
  PER_ROUND: ['Toda la jornada se cierra', 'con su primer partido', 'antes de su primer partido'],
  /** `PER_ROUND` en un cuadro: no hay jornadas, sino grupos y rondas. */
  BRACKET_ROUND: [
    'Cada grupo y cada ronda se cierran',
    'con su primer partido',
    'antes de su primer partido',
  ],
  KNOCKOUT_ROUND: ['Cada ronda se cierra', 'con su primer partido', 'antes de su primer partido'],
  FIRST_MATCH: ['Todo se cierra', 'con el primer partido', 'antes del primer partido'],
};

/** Cuándo se cierran las predicciones, dicho como en el asistente de crear liga. */
function lockText(
  mode: string | null | undefined,
  offset: number | null | undefined,
  date: string | null | undefined,
): string | null {
  if (mode === 'FIXED_DATE') {
    return date
      ? `Todo se cierra el ${new Date(date).toLocaleString('es-ES', {
          day: 'numeric',
          month: 'long',
          hour: '2-digit',
          minute: '2-digit',
        })}.`
      : null;
  }
  const phrase = mode ? LOCK_TEXT[mode] : null;
  if (!phrase) return null;
  const [who, atStart, before] = phrase;
  if (!offset) return `${who} ${atStart}.`;
  const hours = offset / 60;
  const ahead =
    offset % 1440 === 0
      ? `${offset / 1440} ${offset === 1440 ? 'día' : 'días'}`
      : Number.isInteger(hours)
        ? `${hours} ${hours === 1 ? 'hora' : 'horas'}`
        : `${offset} minutos`;
  return `${who} ${ahead} ${before}.`;
}

/** Lo básico de la liga antes de la puntuación: cuándo se cierra y la cuota. */
function LeagueBasics({ lock, fee }: { lock: string | null; fee: string | null }) {
  if (!lock && !fee) return null;
  return (
    <dl className="league-rules-basics">
      {lock && (
        <div>
          <dt>Cierre</dt>
          <dd>{lock}</dd>
        </div>
      )}
      {fee && (
        <div>
          <dt>Cuota</dt>
          <dd>{fee}. Sin pagar no tienes puesto en el ranking.</dd>
        </div>
      )}
    </dl>
  );
}

/**
 * Modal de solo lectura con las reglas de una liga: cuánto da cada acierto ("Puntuación") y las
 * normas en texto libre que escribe el administrador ("Normas").
 */
export default function LeagueRulesModal({
  group,
  onClose,
}: {
  group:
    | {
        id?: number | string | null;
        name?: string;
        rules?: string | null;
        kind?: Group['kind'];
        poolFormat?: Group['poolFormat'];
        lockMode?: string | null;
        lockOffsetMinutes?: number | null;
        lockDate?: string | null;
        entryFee?: boolean;
        entryFeeNote?: string | null;
      }
    | null
    | undefined;
  onClose: () => void;
}) {
  const rules = (group?.rules || '').trim();
  const isTournament = group?.kind === 'TOURNAMENT';
  // Solo las porras tienen puntuación y cierre: el resto enseña sus normas, sin pestañas.
  const normsOnly = group?.kind != null && group.kind !== 'POOL';
  // Sin liga activa el id llega vacío.
  const groupId = group?.id || null;
  const [tab, setTab] = useState<RulesTab>('scoring');
  const dialogRef = useRef<HTMLDivElement>(null);
  // Escape propio: desde Inicio no hay otro manejador que cierre este modal.
  useDialogFocus(dialogRef, { onEscape: onClose });

  const {
    data: scoring,
    isLoading,
    error,
  } = useQuery({
    queryKey: queryKeys.leagueScoring(groupId),
    queryFn: () => fetchLeagueScoring(groupId as number | string),
    enabled: groupId != null && !normsOnly,
  });

  // La lista de ligas no trae el cierre: sale de la ficha de la liga (la que ya tiene la app en caché).
  const { data: detail } = useQuery({
    queryKey: queryKeys.group(groupId),
    queryFn: () => fetchGroup(groupId as number | string),
    enabled: groupId != null && !normsOnly && !group?.lockMode,
  });
  const ownLockMode = group?.lockMode ?? detail?.lockMode;
  const poolFormat = group?.poolFormat ?? detail?.poolFormat;
  const lockMode =
    ownLockMode === 'PER_ROUND' && poolFormat === 'FULL_BRACKET'
      ? 'BRACKET_ROUND'
      : ownLockMode === 'PER_ROUND' && poolFormat === 'KNOCKOUTS_ONLY'
        ? 'KNOCKOUT_ROUND'
        : ownLockMode;
  const lockOffset = group?.lockOffsetMinutes ?? detail?.lockOffsetMinutes;
  const lockDate = group?.lockDate ?? detail?.lockDate;

  return (
    // Pegado arriba: centrado, las pestañas se movían al pasar de una a otra.
    <DialogBackdrop
      className={`paper-dialog-overlay${normsOnly ? '' : ' items-start pt-[10dvh]'}`}
      onDismiss={onClose}
    >
      <div
        className="paper-panel paper-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="league-rules-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="py-4 px-5 border-b border-b-[rgb(var(--ink-rgb)/0.15)] flex flex-col gap-3">
          <div className="flex justify-between items-center gap-3">
            <div className="min-w-0">
              <h2
                className="m-0 poster-title text-[1.5rem] text-[var(--text-main)] overflow-hidden text-ellipsis whitespace-nowrap"
                id="league-rules-title"
              >
                Reglas
              </h2>
            </div>
            <button
              className="bg-[rgb(var(--ink-rgb)/0.08)] bg-none border-none text-[var(--text-main)] w-11 h-11 rounded-full cursor-pointer shrink-0"
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
            >
              ✕
            </button>
          </div>
          {!normsOnly && <RulesTabs idPrefix="league-rules" tab={tab} onChange={setTab} />}
        </div>

        <div className="py-4.5 px-5 overflow-y-auto flex-1">
          {!normsOnly && tab === 'scoring' && (
            <div
              id="league-rules-panel-scoring"
              role="tabpanel"
              aria-labelledby="league-rules-tab-scoring"
            >
              {groupId == null && (
                <p className="m-0 text-[var(--text-muted)] text-[0.9375rem]">
                  Elige una liga para ver su puntuación.
                </p>
              )}
              {isLoading && <PaperLoading label="Cargando puntuación" embedded />}
              {error && (
                <p className="m-0 text-[var(--text-muted)] text-[0.9375rem]" role="alert">
                  {errorMessage(error, 'No se pudo cargar la puntuación.')}
                </p>
              )}
              {scoring && (
                <LeagueBasics
                  lock={
                    scoring.poolFormat === 'SEASON'
                      ? [
                          seasonLockText(scoring.seasonPhases ?? [], lockMode),
                          lockOffset ? `Todo, ${describeLockOffset(lockOffset)}.` : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                      : lockText(lockMode, lockOffset, lockDate)
                  }
                  fee={group?.entryFee ? group.entryFeeNote || 'la indica quien administra' : null}
                />
              )}
              {scoring && <ScoringRulesPanel scoring={scoring} />}
            </div>
          )}

          {(normsOnly || tab === 'norms') && (
            <div
              id="league-rules-panel-norms"
              role={normsOnly ? undefined : 'tabpanel'}
              aria-labelledby={normsOnly ? undefined : 'league-rules-tab-norms'}
            >
              {rules ? (
                <p className="m-0 whitespace-pre-wrap leading-[1.6] text-[0.9375rem] text-[var(--text-main)]">
                  {rules}
                </p>
              ) : (
                <p className="m-0 text-[var(--text-muted)] text-[0.9375rem]">
                  {isTournament
                    ? 'Todavía no hay normas escritas.'
                    : normsOnly
                      ? 'Todavía no hay normas escritas.'
                      : 'Todavía no hay normas escritas.'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </DialogBackdrop>
  );
}
