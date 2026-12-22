import { useState, type FormEvent } from 'react';
import AnimatedNumber from '../AnimatedNumber';
import SheetDialog from '../SheetDialog';
import { GripVertical } from 'lucide-react';
import { useFlip } from '../../hooks/useFlip';
import { useDragReorder } from '../../hooks/useDragReorder';
import type { PokerResultsEdit, PokerSession } from '../../services/endpoints/poker';
import PokerDatePicker from './PokerDatePicker';
import { RosterAvatar } from '../RosterFaces';
import { eurosRounded } from './pokerFormat';

interface Props {
  session: PokerSession;
  busy: boolean;
  onSave: (changes: PokerResultsEdit) => Promise<boolean>;
  onClose: () => void;
}

/** Céntimos a texto de euros para un campo numérico (sin ceros de más). */
const eurosInput = (cents: number) => String(cents / 100);
/** Lo escrito en un campo de euros, en céntimos; vacío o inválido cuenta como 0. */
const cents = (text: string) =>
  Math.max(0, Math.round((Number(text.replace(',', '.')) || 0) * 100));
const pointsValue = (text: string) =>
  Math.max(0, Math.round((Number(text.replace(',', '.')) || 0) * 100) / 100);

/**
 * Corrige todo un torneo cerrado: fecha, precios, orden final, recompras y add-ons, y el premio y los
 * puntos de cada puesto. El bote y lo que sobra se recalculan mientras se escribe.
 */
export default function PokerResultEditor({ session, busy, onSave, onClose }: Props) {
  const { rebuy, addOn } = session.settings;
  const [date, setDate] = useState(session.date);
  const [buyIn, setBuyIn] = useState(eurosInput(session.settings.buyInCents));
  const [rebuyCost, setRebuyCost] = useState(eurosInput(rebuy?.costCents ?? 0));
  const [addOnCost, setAddOnCost] = useState(eurosInput(addOn?.costCents ?? 0));
  const hasChips = session.results.some((result) => result.finalChips != null);
  const [clearChips, setClearChips] = useState(false);
  const [rows, setRows] = useState(() =>
    session.results.map((result) => ({
      playerId: result.playerId,
      name: result.name,
      rebuys: result.rebuys,
      addOns: result.addOns,
      // Lo ya apuntado a mano por encima del límite se puede dejar como está.
      notedRebuys: result.rebuys,
      notedAddOns: result.addOns,
    })),
  );
  // El premio y los puntos van con el puesto, no con el jugador: al reordenar se quedan en su sitio.
  const [places, setPlaces] = useState(() =>
    session.results.map((result) => ({
      prize: eurosInput(result.prizeCents),
      points: String(result.points ?? 0),
    })),
  );

  // ↑/↓: las filas se deslizan a su nuevo puesto en vez de saltar.
  const listRef = useFlip<HTMLOListElement>(rows.map((row) => row.playerId).join(','));

  // Mueve la fila de `from` a `to` (↑/↓ o arrastre desde el asa, T11); en funcional porque al
  // arrastrar pueden llegar varios movimientos antes de repintar.
  function moveRow(from: number, to: number) {
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
  }
  function move(index: number, step: -1 | 1) {
    moveRow(index, index + step);
  }
  const dragProps = useDragReorder(moveRow);

  function patch(index: number, change: Partial<(typeof rows)[number]>) {
    setRows(rows.map((row, position) => (position === index ? { ...row, ...change } : row)));
  }

  function patchPlace(index: number, change: Partial<(typeof places)[number]>) {
    setPlaces(
      places.map((place, position) => (position === index ? { ...place, ...change } : place)),
    );
  }

  const pot = rows.reduce(
    (sum, row) =>
      sum + cents(buyIn) + row.rebuys * cents(rebuyCost) + row.addOns * cents(addOnCost),
    0,
  );
  const shared = places.reduce((sum, place) => sum + cents(place.prize), 0);
  const leftover = pot - shared;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await onSave({
      date,
      buyInCents: cents(buyIn),
      rebuyCostCents: rebuy ? cents(rebuyCost) : undefined,
      addOnCostCents: addOn ? cents(addOnCost) : undefined,
      clearChips: clearChips || undefined,
      standings: rows.map(({ playerId, rebuys, addOns }, index) => ({
        playerId,
        rebuys,
        addOns,
        prizeCents: cents(places[index].prize),
        points: pointsValue(places[index].points),
      })),
    });
    if (saved) onClose();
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
        onChange={(event) => set(Math.max(0, Math.trunc(Number(event.target.value) || 0)))}
      />
    </label>
  );

  const money = (label: string, value: string, set: (text: string) => void, aria?: string) => (
    <label className="poker-edit-count">
      <span aria-hidden={aria ? true : undefined}>{label}</span>
      <input
        aria-label={aria}
        type="number"
        inputMode="decimal"
        className="glass-input"
        min={0}
        step={0.01}
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );

  return (
    <SheetDialog
      title="Editar torneo"
      subtitle="Todo se puede corregir: el bote y lo que sobra se recalculan al momento."
      onClose={onClose}
    >
      <form
        className="sheet-dialog-body poker-result-editor"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset className="poker-edit-basics">
          <legend>Torneo</legend>
          <div className="poker-edit-date">
            <PokerDatePicker label="Fecha" value={date} onChange={setDate} past />
          </div>
          {money('Entrada (€)', buyIn, setBuyIn)}
          {rebuy && money('Recompra (€)', rebuyCost, setRebuyCost)}
          {addOn && money('Add-on (€)', addOnCost, setAddOnCost)}
          {hasChips && (
            <label className="poker-edit-clear-chips">
              <input
                type="checkbox"
                checked={clearChips}
                onChange={(event) => setClearChips(event.target.checked)}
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
              <span className="poker-edit-place">{index + 1}.º</span>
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
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="glass-btn poker-icon-btn"
                  aria-label={`Bajar a ${row.name}`}
                  disabled={index === rows.length - 1}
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
                  `Premio del ${index + 1}.º`,
                )}
                <label className="poker-edit-count">
                  <span aria-hidden="true">Puntos</span>
                  <input
                    aria-label={`Puntos del ${index + 1}.º`}
                    type="number"
                    inputMode="decimal"
                    className="glass-input"
                    min={0}
                    max={1000}
                    step={0.01}
                    value={places[index].points}
                    onChange={(event) => patchPlace(index, { points: event.target.value })}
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
          <button type="button" className="glass-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </SheetDialog>
  );
}
