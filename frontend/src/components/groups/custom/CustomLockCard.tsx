import { useEffect, useState, type RefObject } from 'react';
import { CalendarClock } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { fetchLockClosing, setCustomLockConfig, type CustomLockMode } from '../../../services/api';
import { confirmAction } from '../../../utils/confirmAction';
import { localToIso, toLocalInput } from '../../../utils/deviceTime';
import { queryKeys } from '../../../services/queryKeys';
import { useCustomLock } from '../../../hooks/useCustomLock';
import type { Group } from '../../../types/api';
import { isMatchBasedFormat } from '../../../utils/poolFormat';
import { isNbaCompetition } from '../../../utils/nbaPlayoffs';
import { formatMatchDate, type SaveAction } from './customCompetition';
import {
  BRACKET_LOCK_MODES,
  DRAWN_KNOCKOUT_LOCK_MODES,
  FIGHT_NIGHT_LOCK_MODES,
  SERIES_LOCK_MODES,
  LOCK_UNIT_MINUTES,
  LOCK_UNIT_ITEMS,
  matchdayLockModes,
  MAX_LOCK_OFFSET_MINUTES,
  SINGLE_LOCK_MODES,
  seasonLockModes,
  describeLockOffset,
  splitLockOffset,
  type LockUnit,
} from './lockModes';
import SelectMenu from '../../SelectMenu';
import Field from '../../Field';
import LoadError from '../../LoadError';
import { useSectionDraft } from '../../league/sectionDraft';

function describe(
  mode: CustomLockMode,
  offsetMinutes: number,
  matchday: boolean,
  knockoutDraw = false,
  multiCompetition = false,
  fightNights = false,
  series = false,
  competitionExternalId: string | null = null,
): string {
  if (mode === 'FIXED_DATE') return 'Fecha fija';
  const margin = offsetMinutes ? ` · ${describeLockOffset(offsetMinutes)}` : '';
  const modes = matchday
    ? fightNights
      ? FIGHT_NIGHT_LOCK_MODES
      : matchdayLockModes(multiCompetition, competitionExternalId)
    : series
      ? SERIES_LOCK_MODES
      : knockoutDraw
        ? DRAWN_KNOCKOUT_LOCK_MODES
        : BRACKET_LOCK_MODES;
  return `${modes.find((item) => item.value === mode)?.label ?? mode}${margin}`;
}

/** Lo que el cierre nuevo cierra en el momento, o vacío si nada. */
function closingText({
  matches,
  ties,
  groups,
  standings,
  reversible,
}: Awaited<ReturnType<typeof fetchLockClosing>>): string {
  const some = (count: number, one: string, many: string) =>
    count > 0 ? [`${count} ${count === 1 ? one : many}`] : [];
  const parts = [
    ...some(matches, 'partido', 'partidos'),
    ...some(ties, 'cruce', 'cruces'),
    ...some(groups, 'grupo', 'grupos'),
    ...(standings ? ['la clasificación'] : []),
  ];
  if (parts.length === 0) return '';
  const verb = matches + ties + groups + Number(standings) === 1 ? 'cierra' : 'cierran';
  return `Se ${verb} ya ${parts.join(', ')}${reversible ? '' : ' y no se puede deshacer'}.`;
}

/**
 * Cómo y cuándo se cierran los pronósticos de una liga. En una de cuadro, el cierre por rondas o por
 * partidos solo existe cuando se pronostica cruce a cruce (personalizado o torneo con cuadro propio);
 * en una por jornadas se cierra cada partido, cada día o cada jornada.
 */
export default function CustomLockCard({
  group,
  save,
  allowProgressive = true,
  discarded,
}: {
  group: Group;
  save: SaveAction;
  allowProgressive?: boolean;
  /** Si el panel se ha cerrado descartando lo escrito: entonces ya no se pregunta ni se envía. */
  discarded?: RefObject<boolean>;
}) {
  const queryClient = useQueryClient();
  // Superviviente también se pronostica partido a partido.
  const matchday = isMatchBasedFormat(group.poolFormat);
  const season = group.poolFormat === 'SEASON';
  const series = Boolean(group.knockoutDraw) && isNbaCompetition(group.competitionExternalId);
  const lock = useCustomLock(group.id.toString());
  const current = lock.state;
  const [mode, setMode] = useState<CustomLockMode>('FIXED_DATE');
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState(0);
  const [unit, setUnit] = useState<LockUnit>('hours');

  const offsetMinutes = Math.max(0, Math.round(amount)) * LOCK_UNIT_MINUTES[unit];
  // Con fecha fija el margen ni se ve ni se guarda.
  const marginTooLong = mode !== 'FIXED_DATE' && offsetMinutes > MAX_LOCK_OFFSET_MINUTES;
  const differsFrom = (state: NonNullable<typeof current>) =>
    mode !== state.mode ||
    (mode === 'FIXED_DATE'
      ? date !== toLocalInput(state.lockDate)
      : offsetMinutes !== state.offsetMinutes);

  // El estado se vuelve a pedir cada minuto y puede haberlo cambiado otro administrador: el formulario lo
  // sigue mientras no se haya tocado; lo que se está editando no se pisa.
  const [filled, setFilled] = useState<typeof current>();
  const editing = filled !== undefined && differsFrom(filled);
  useEffect(() => {
    if (!current || current === filled || editing) return;
    setFilled(current);
    setMode(current.mode);
    setDate(current.mode === 'FIXED_DATE' ? toLocalInput(current.lockDate) : '');
    const offset = splitLockOffset(current.offsetMinutes);
    setAmount(offset.amount);
    setUnit(offset.amount ? offset.unit : 'hours');
  }, [current, filled, editing]);

  useSectionDraft('lock', current !== undefined && filled !== undefined && differsFrom(current));
  let modes = BRACKET_LOCK_MODES;
  const fightNights = group.formatType === 'EVENTS';
  if (matchday)
    modes = fightNights
      ? FIGHT_NIGHT_LOCK_MODES
      : matchdayLockModes(
          Boolean(group.multiCompetition),
          group.competitionExternalId,
          group.customCompetition,
        );
  else if (season) modes = seasonLockModes(group.seasonPhases ?? []);
  else if (series) modes = SERIES_LOCK_MODES;
  else if (group.knockoutDraw) modes = DRAWN_KNOCKOUT_LOCK_MODES;
  else if (!allowProgressive) {
    modes = SINGLE_LOCK_MODES;
  }
  const selected = modes.find((item) => item.value === mode) ?? modes[0];

  let status = 'Sin fijar';
  if (!current) status = lock.failed ? 'No disponible' : 'Cargando…';
  if (current && season) {
    const label = modes.find((item) => item.value === current.mode)?.label ?? 'Al empezar';
    status = [label, describeLockOffset(current.offsetMinutes)].filter(Boolean).join(' · ');
  } else if (current && matchday) {
    status = describe(
      current.mode,
      current.offsetMinutes,
      true,
      false,
      Boolean(group.multiCompetition),
      fightNights,
      false,
      group.competitionExternalId,
    );
  } else if (current && lock.configured) {
    status = describe(
      current.mode,
      current.offsetMinutes,
      false,
      group.knockoutDraw,
      false,
      false,
      series,
    );
    if (current.fullyLocked) status += ' · cerrado';
    else if (current.mode === 'FIXED_DATE' || current.mode === 'FIRST_MATCH') {
      status += current.lockDate ? ` · ${formatMatchDate(current.lockDate)}` : '';
    }
  } else if (current?.mode === 'FIRST_MATCH') {
    status = 'Esperando a que algún partido tenga fecha';
  }

  return (
    <section className="league-admin-card">
      <div className="league-admin-card-head">
        <h3>
          <CalendarClock size={14} aria-hidden="true" />
          Cierre de predicciones
        </h3>
        <span className="league-admin-card-meta">{status}</span>
      </div>
      {lock.failed && <LoadError message="No se pudo cargar el cierre." onRetry={lock.retry} />}
      {current?.nextLockAt &&
        !current.fullyLocked &&
        current.mode !== 'FIXED_DATE' &&
        !matchday && (
          <p className="league-admin-muted">
            Próximo cierre: {formatMatchDate(current.nextLockAt)}.
          </p>
        )}
      {current && (
        <form
          className="custom-admin-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const config = {
              mode,
              offsetMinutes: mode === 'FIXED_DATE' ? 0 : offsetMinutes,
              lockDate: mode === 'FIXED_DATE' ? localToIso(date) : null,
            };
            let message: string;
            try {
              message = closingText(await fetchLockClosing(group.id, config));
            } catch (reason) {
              void save(() => Promise.reject(reason), '');
              return;
            }
            if (discarded?.current) return;
            const confirmed =
              !message ||
              (await confirmAction({
                title: '¿Guardar el cierre?',
                message,
                confirmLabel: 'Guardar cierre',
              }));
            if (!confirmed) return;
            void save(async () => {
              const state = await setCustomLockConfig(group.id, config);
              queryClient.setQueryData(queryKeys.customLockState(group.id.toString()), state);
              setFilled(state);
              // Ya está guardado y a la vista: lo demás se pone al día por detrás.
              void queryClient.invalidateQueries({
                queryKey: queryKeys.group(group.id.toString()),
              });
              void queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
            }, 'Cierre de predicciones guardado');
          }}
        >
          {modes.length > 0 && (
            <fieldset className="league-admin-field custom-lock-modes">
              <legend>Cuándo se cierran</legend>
              {modes.map((item) => (
                <label key={item.value} className="custom-lock-mode">
                  <input
                    type="radio"
                    name="custom-lock-mode"
                    value={item.value}
                    checked={mode === item.value}
                    onChange={() => setMode(item.value)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
              <p className="league-admin-muted m-0">{selected?.hint}</p>
            </fieldset>
          )}

          {mode === 'FIXED_DATE' ? (
            <Field
              id="custom-admin-lock-date"
              label="Fecha y hora de cierre"
              className="league-admin-field"
            >
              <input
                id="custom-admin-lock-date"
                className="glass-input"
                type="datetime-local"
                required
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          ) : (
            <Field
              id="custom-admin-lock-offset"
              className="league-admin-field"
              label={
                mode === 'PER_MATCH'
                  ? 'Margen antes del partido'
                  : 'Margen antes del primer partido'
              }
              hint="0 = justo al empezar. Máximo 30 días."
              error={marginTooLong ? 'El margen máximo es de 30 días.' : undefined}
            >
              {(control) => (
                <div className="flex gap-2">
                  <input
                    {...control}
                    className="glass-input w-24"
                    type="number"
                    min={0}
                    step={1}
                    value={amount}
                    onChange={(event) => setAmount(Number(event.target.value) || 0)}
                  />
                  <SelectMenu
                    className="glass-input"
                    label="Unidad del margen"
                    value={unit}
                    onChange={(next) => setUnit(next as LockUnit)}
                    items={LOCK_UNIT_ITEMS}
                  />
                </div>
              )}
            </Field>
          )}

          <button
            type="submit"
            className="league-admin-btn is-primary"
            disabled={(mode === 'FIXED_DATE' && !date) || marginTooLong}
          >
            Guardar cierre
          </button>
        </form>
      )}
      <p className="league-admin-muted">
        Lo ya cerrado con predicciones no se vuelve a abrir.
        {lock.progressive &&
          !matchday &&
          ' Quien no envíe su predicción antes del primer cierre se queda fuera.'}
      </p>
    </section>
  );
}
