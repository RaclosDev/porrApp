import { useRef, useState, type FormEvent } from 'react';
import AnimatedNumber from '../AnimatedNumber';
import SheetDialog from '../SheetDialog';
import { GripVertical } from 'lucide-react';
import { useFlip } from '../../hooks/useFlip';
import { useDragReorder } from '../../hooks/useDragReorder';
import { confirmAction } from '../../utils/confirmAction';
import { leaveDialog } from '../../utils/unsavedChanges';
import type { PokerResultsEdit, PokerSession } from '../../services/endpoints/poker';
import PokerDatePicker from './PokerDatePicker';
import DecimalInput from './settings/DecimalInput';
import { RosterAvatar } from '../RosterFaces';
import { eurosRounded, noLeadingZero } from './pokerFormat';
import { mergeChanges } from './settings/settingsDraft';
import {
  chipsConflict,
  confirmOverPot,
  evenSlots,
  moveRow,
  stepTarget,
  tieKeys,
  type PlaceSlot,
} from './pokerPlaces';

interface Props {
  session: PokerSession;
  busy: boolean;
  /** `opened`, el torneo del que parte lo escrito; si otra persona lo cambió, devuelve cómo ha quedado. */
  onSave: (changes: PokerResultsEdit, opened: PokerSession) => Promise<boolean | PokerSession>;
  onClose: () => void;
}

/** Céntimos a texto de euros para un campo numérico (sin ceros de más). */
const eurosInput = (cents: number) => String(cents / 100);
/** Lo escrito en un campo de euros, en céntimos; vacío o inválido cuenta como 0. */
const cents = (text: string) =>
  Math.max(0, Math.round((Number(text.replace(',', '.')) || 0) * 100));
const asNumber = (text: string) => (text ? Number(text) : NaN);
const asText = (value: number) => (Number.isNaN(value) ? '' : String(value));
const pointsValue = (text: string) =>
  Math.max(0, Math.round((Number(text.replace(',', '.')) || 0) * 100) / 100);

const basicsOf = ({ date, settings }: PokerSession) => ({
  date,
  buyIn: eurosInput(settings.buyInCents),
  rebuyCost: eurosInput(settings.rebuy?.costCents ?? 0),
  addOnCost: eurosInput(settings.addOn?.costCents ?? 0),
});

const rowsOf = ({ results }: PokerSession) =>
  results.map((result) => ({
    playerId: result.playerId,
    name: result.name,
    place: result.place,
    chips: result.finalChips ?? null,
    rebuys: result.rebuys,
    addOns: result.addOns,
    // Lo ya apuntado a mano por encima del límite se puede dejar como está.
    notedRebuys: result.rebuys,
    notedAddOns: result.addOns,
  }));

const slotsOf = ({ results }: PokerSession): PlaceSlot[] =>
  results.map((result) => ({
    prize: eurosInput(result.prizeCents),
    points: String(result.points ?? 0),
  }));

/**
 * Corrige todo un torneo cerrado: fecha, precios, orden final, recompras y add-ons, y el premio y los
 * puntos de cada puesto. El bote y lo que sobra se recalculan mientras se escribe. Mover a uno no toca las
 * fichas ni los empates de los demás.
 */
export default function PokerResultEditor({ session, busy, onSave, onClose }: Props) {
  const [opened, setOpened] = useState(session);
  const { rebuy, addOn } = opened.settings;
  const [basics, setBasics] = useState(() => basicsOf(session));
  const { date, buyIn, rebuyCost, addOnCost } = basics;
  const setBasic = (key: keyof typeof basics) => (value: string) =>
    setBasics((current) => ({ ...current, [key]: value }));
  const hasChips = opened.results.some((result) => result.finalChips != null);
  const [clearChips, setClearChips] = useState(false);
  const initialRows = rowsOf(opened);
  const [rows, setRows] = useState(initialRows);
  // El premio y los puntos van con el puesto, no con el jugador: al reordenar se quedan en su sitio.
  const [slots, setSlots] = useState(() => slotsOf(session));
  /** Empates cuyos premios se quedan como están escritos; los que nacen al mover se reparten a medias. */
  const [settled, setSettled] = useState(() => tieKeys(initialRows));
  const places = evenSlots(slots, rows, settled);
  const moved = rows.some(
    (row, index) =>
      row.playerId !== initialRows[index].playerId || row.place !== initialRows[index].place,
  );

  /** Suma a lo escrito lo que otra persona guardó mientras tanto. */
  function takeIn(theirs: PokerSession) {
    const saved = rowsOf(theirs);
    const samePlayers = saved.every((row) =>
      rows.some(({ playerId }) => playerId === row.playerId),
    );
    // El orden es de quien lo ha movido; las compras se juntan jugador a jugador.
    const order = moved && samePlayers ? rows : saved;
    const base = slotsOf(opened);
    setBasics(mergeChanges(basicsOf(opened), basics, basicsOf(theirs)));
    setRows(
      order.map(({ playerId, place }) => {
        const byId = (row: { playerId: number }) => row.playerId === playerId;
        const [was, mine, now] = [initialRows.find(byId), rows.find(byId), saved.find(byId)!];
        return { ...(was && mine ? mergeChanges(was, mine, now) : now), place };
      }),
    );
    setSlots(
      slotsOf(theirs).map((slot, index) =>
        base[index] ? mergeChanges(base[index], slots[index], slot) : slot,
      ),
    );
    setSettled((current) => [...current, ...tieKeys(saved)]);
    setOpened(theirs);
  }

  // ↑/↓: las filas se deslizan a su nuevo puesto en vez de saltar.
  const listRef = useFlip<HTMLOListElement>(rows.map((row) => row.playerId).join(','));

  const [sheetKey, setSheetKey] = useState(0);
  const asking = useRef(false);
  const dirty =
    clearChips ||
    JSON.stringify([basics, rows, slots]) !==
      JSON.stringify([basicsOf(opened), initialRows, slotsOf(opened)]);
  /** Con algo corregido sin guardar, pregunta antes de cerrar. */
  async function close() {
    if (asking.current) return;
    if (dirty) {
      asking.current = true;
      const leave = await confirmAction(leaveDialog('Lo que has corregido no se ha guardado.'));
      asking.current = false;
      if (!leave) {
        // Deslizada hacia abajo, la hoja ya había salido de la pantalla: vuelve a entrar.
        const sheet = listRef.current?.closest<HTMLElement>('.sheet-dialog');
        if (sheet?.style.transform) setSheetKey((key) => key + 1);
        return;
      }
    }
    onClose();
  }

  // Mueve la fila de `from` a `to` (↑/↓ o arrastre desde el asa, T11); en funcional porque al
  // arrastrar pueden llegar varios movimientos antes de repintar.
  const dragProps = useDragReorder((from, to) => setRows((current) => moveRow(current, from, to)));
  function move(index: number, step: -1 | 1) {
    const target = stepTarget(rows, index, step);
    if (target !== null) setRows(moveRow(rows, index, target));
  }

  /**
   * Sin fichas, los que seguían en la mesa comparten el primer puesto; al volver atrás, como estaban. Si una
   * corrección ya puso a un eliminado por delante de alguno, los puestos son los corregidos.
   */
  function toggleChips(clear: boolean) {
    setClearChips(clear);
    const isOut = (row: { playerId: number }) => opened.eliminations.includes(row.playerId);
    const dealt = initialRows.filter((row) => !isOut(row)).length;
    const mixed = initialRows.slice(0, dealt).some(isOut);
    const shared = initialRows.map((row, index) =>
      index < dealt && !mixed ? { ...row, place: 1 } : row,
    );
    const from = clear ? initialRows : shared;
    const untouched = rows.every(
      (row, index) => row.playerId === from[index].playerId && row.place === from[index].place,
    );
    if (!untouched) return;
    const to = clear ? shared : initialRows;
    setRows(rows.map((row, index) => ({ ...row, place: to[index].place })));
    setSettled((current) => [...current, ...tieKeys(shared)]);
  }

  function patch(index: number, change: Partial<(typeof rows)[number]>) {
    setRows(rows.map((row, position) => (position === index ? { ...row, ...change } : row)));
  }

  function patchPlace(index: number, change: Partial<PlaceSlot>) {
    setSlots(places.map((slot, position) => (position === index ? { ...slot, ...change } : slot)));
    setSettled(tieKeys(rows));
  }

  const pot = rows.reduce(
    (sum, row) =>
      sum + cents(buyIn) + row.rebuys * cents(rebuyCost) + row.addOns * cents(addOnCost),
    0,
  );
  const shared = places.reduce((sum, place) => sum + cents(place.prize), 0);
  const leftover = pot - shared;

  // `busy` solo cambia al repintar: un segundo toque en el mismo instante no vuelve a guardar.
  const saving = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    try {
      await save();
    } finally {
      saving.current = false;
    }
  }

  async function save() {
    const conflict = moved && !clearChips ? chipsConflict(rows) : null;
    if (
      conflict &&
      !(await confirmAction({
        title: 'El orden no cuadra con las fichas',
        message: conflict,
        confirmLabel: 'Guardar este orden',
        tone: 'neutral',
      }))
    )
      return;
    if (!(await confirmOverPot(pot, shared))) return;
    const changes = {
      date,
      buyInCents: cents(buyIn),
      rebuyCostCents: rebuy ? cents(rebuyCost) : undefined,
      addOnCostCents: addOn ? cents(addOnCost) : undefined,
      clearChips: (clearChips && hasChips) || undefined,
      standings: rows.map(({ playerId, place, rebuys, addOns }, index) => ({
        playerId,
        place,
        rebuys,
        addOns,
        prizeCents: cents(places[index].prize),
        points: pointsValue(places[index].points),
      })),
    };
    const saved = await onSave(changes, opened);
    if (typeof saved === 'object') takeIn(saved);
    else if (saved) onClose();
  }

  const counter = (
    label: string,
    name: string,
    value: number,
    limit: number | null,
    noted: number,
    set: (n: number) => void,
  ) => (
    <label className="poker-edit-count">
      <span aria-hidden="true">{label}</span>
      <input
        aria-label={`${label} de ${name}`}
        type="number"
        inputMode="numeric"
        className="glass-input"
        min={0}
        max={limit === null ? 99 : Math.max(limit, noted)}
        value={value}
        onChange={(event) => set(Math.max(0, Math.trunc(noLeadingZero(event.currentTarget) || 0)))}
      />
    </label>
  );

  const money = (label: string, value: string, set: (text: string) => void, aria?: string) => (
    <label className="poker-edit-count">
      <span aria-hidden={aria ? true : undefined}>{label}</span>
      <DecimalInput
        aria-label={aria}
        className="glass-input"
        value={asNumber(value)}
        onChange={(euros) => set(asText(euros))}
      />
    </label>
  );

  return (
    <SheetDialog
      key={sheetKey}
      title="Editar torneo"
      subtitle="Todo se puede corregir: el bote y lo que sobra se recalculan al momento."
      onClose={() => void close()}
    >
      <form
        className="sheet-dialog-body poker-result-editor"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset className="poker-edit-basics">
          <legend>Torneo</legend>
          <div className="poker-edit-date">
            <PokerDatePicker label="Fecha" value={date} onChange={setBasic('date')} past />
          </div>
          {money('Entrada (€)', buyIn, setBasic('buyIn'))}
          {rebuy && money('Recompra (€)', rebuyCost, setBasic('rebuyCost'))}
          {addOn && money('Add-on (€)', addOnCost, setBasic('addOnCost'))}
          {hasChips && (
            <label className="poker-edit-clear-chips">
              <input
                type="checkbox"
                checked={clearChips}
                onChange={(event) => toggleChips(event.target.checked)}
              />
              Las fichas no se contaron: quitarlas
            </label>
          )}
        </fieldset>
        <dl className="poker-edit-totals" aria-live="polite">
          <div>
            <dt>Bote</dt>
            <dd>
              <AnimatedNumber value={pot} format={eurosRounded} />
            </dd>
          </div>
          <div>
            <dt>Repartido</dt>
            <dd>
              <AnimatedNumber value={shared} format={eurosRounded} />
            </dd>
          </div>
          <div className={leftover < 0 ? 'is-over' : undefined}>
            <dt>{leftover < 0 ? 'Se pasa' : 'Sobra'}</dt>
            <dd>
              <AnimatedNumber value={Math.abs(leftover)} format={eurosRounded} />
            </dd>
          </div>
        </dl>
        <ol ref={listRef} className="poker-edit-list" aria-label="Clasificación final">
          {rows.map((row, index) => (
            <li key={row.playerId} data-flip-key={row.playerId}>
              <span className="poker-edit-place">{row.place}.º</span>
              <span className="poker-player">
                <RosterAvatar playerId={row.playerId} name={row.name} size={28} />
                <strong>{row.name}</strong>
              </span>
              <span className="poker-edit-move">
                <span className="drag-handle" aria-hidden="true" {...dragProps(index)}>
                  <GripVertical size={16} />
                </span>
                <button
                  type="button"
                  className="glass-btn poker-icon-btn"
                  aria-label={`Subir a ${row.name}`}
                  disabled={stepTarget(rows, index, -1) === null}
                  onClick={() => move(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="glass-btn poker-icon-btn"
                  aria-label={`Bajar a ${row.name}`}
                  disabled={stepTarget(rows, index, 1) === null}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
              </span>
              <span className="poker-edit-fields">
                {money(
                  'Premio (€)',
                  places[index].prize,
                  (prize) => patchPlace(index, { prize }),
                  `Premio de ${row.name}`,
                )}
                <label className="poker-edit-count">
                  <span aria-hidden="true">Puntos</span>
                  <DecimalInput
                    aria-label={`Puntos de ${row.name}`}
                    className="glass-input"
                    max={1000}
                    value={asNumber(places[index].points)}
                    onChange={(points) => patchPlace(index, { points: asText(points) })}
                  />
                </label>
                {rebuy &&
                  counter(
                    'Recompras',
                    row.name,
                    row.rebuys,
                    rebuy.limit,
                    row.notedRebuys,
                    (rebuys) => patch(index, { rebuys }),
                  )}
                {addOn &&
                  counter('Add-ons', row.name, row.addOns, addOn.limit, row.notedAddOns, (addOns) =>
                    patch(index, { addOns }),
                  )}
              </span>
            </li>
          ))}
        </ol>
        <div className="poker-actions">
          <button type="submit" className="glass-btn primary-btn" disabled={busy}>
            Guardar cambios
          </button>
          <button type="button" className="glass-btn" disabled={busy} onClick={() => void close()}>
            Cancelar
          </button>
        </div>
      </form>
    </SheetDialog>
  );
}
