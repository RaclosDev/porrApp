import { useRef, useState } from 'react';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { correctionTitle, isSingleShot } from '../boardFormat';
import EntryButtons from './EntryButtons';
import KeptDraft from './KeptDraft';
import RoundCounters, { CountersToggle } from './RoundCounters';
import SideFaces from './SideFaces';
import SideStatus, { SideTotal } from './SideStatus';
import { keptEntry, useEntryDraft } from './draft';
import {
  confirmMissing,
  notWhole,
  parseWhole,
  savedValue,
  sendEntry,
  useCounters,
  type Counters,
} from './entryValues';
import { takenText, useLateRound } from './lateRound';
import { othersBusy, type EntryInputProps } from './sheetTypes';
import { useSendingSides } from './useSendingSides';

interface Written {
  points: Record<number, string>;
  setWinner: number | null;
  counters: Counters;
}

/** Puntos por lado: por ronda, por juegos, resultado final y enfrentamiento con marcador. */
export default function PointsInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, onInstantWin, closed } = props;
  const mode = match.rules.mode ?? null;
  // Un juego ganado de golpe se guarda como «ganó» con la mano a cero: al corregirlo, eso es lo que se ve.
  const instantWinner =
    match.sheet === 'SETS' &&
    editing &&
    editing.values.every((value) => !value.points) &&
    editing.values.find((value) => value.won)?.sideId;
  const [before] = useState(() => keptEntry(props)?.value as Written | undefined);
  const [setWinner, setSetWinner] = useState<number | null>(
    before ? before.setWinner : instantWinner || null,
  );
  const [points, setPoints] = useState<Record<number, string>>(
    () =>
      before?.points ??
      Object.fromEntries(
        match.sides.map((side) => [
          side.id,
          instantWinner ? '' : (savedValue(editing, side.id)?.points?.toString() ?? ''),
        ]),
      ),
  );
  const counters = useCounters(match, editing, before?.counters);
  const [extrasOpen, setExtrasOpen] = useState(counters.any);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const alive = match.sides.filter(
    (side) => !match.state.sides.find((s) => s.sideId === side.id)?.eliminated,
  );

  const parsed = (sideId: number) => parseWhole(points[sideId]);
  // Lo escrito que no es un número entero («1,5»): se avisa al guardar y no se guarda nada.
  const wrong = match.sides.findIndex((side) => Number.isNaN(parsed(side.id)));
  const [warned, setWarned] = useState(false);
  const refused = () => {
    if (wrong < 0) return false;
    setWarned(true);
    inputs.current[wrong]?.focus();
    return true;
  };
  const anyPoints = match.sides.some((side) => parsed(side.id) !== null);
  const valuesFor = (winner: number | null) =>
    match.sides.map((side) => ({
      sideId: side.id,
      points: parsed(side.id) ?? (match.sheet === 'FINAL' || match.sheet === 'VERSUS' ? null : 0),
      won: side.id === winner,
      extras: counters.of(side.id),
    }));
  const draft = useEntryDraft(
    props,
    { points, setWinner, counters: counters.all },
    valuesFor(setWinner),
  );
  const late = useLateRound(props, draft.written);
  const notice = draft.notice ?? (late.late ? `${takenText(match)}.` : null);
  const clear = () => {
    setPoints({});
    setSetWinner(null);
    setWarned(false);
    counters.reset();
    draft.done();
  };
  const invertSign = (sideId: number) =>
    setPoints((current) => {
      const text = (current[sideId] ?? '').trim();
      return { ...current, [sideId]: text.startsWith('-') ? text.slice(1) : `-${text}` };
    });
  const sending = useSendingSides();
  // Las rondas van en fila: con una de camino ya se puede apuntar la siguiente.
  const inLine = !editing && !isSingleShot(match.sheet, match.rules);
  const waiting = inLine ? othersBusy(actions) : actions.busy;
  const save = async (winner?: number) => {
    if (refused()) return false;
    // «Gana el juego» es de un toque: como quien gana, pregunta si la mano del otro acaba de llegar.
    if (late.doubtful(winner !== undefined) && !(await late.confirm())) return false;
    const values = valuesFor(winner ?? null);
    const clearAll = () => {
      clear();
      if (winner === undefined || !inLine) inputs.current[0]?.focus();
    };
    if (!inLine) return late.track(() => sendEntry(props, values, clearAll));
    const written = { points, setWinner, counters: counters.all };
    const back = late.mark();
    const restore = () => {
      setPoints(written.points);
      setSetWinner(written.setWinner);
      counters.put(written.counters);
      back();
    };
    // En las casillas no cabe quién ha ganado el juego de golpe.
    return late.track(() =>
      draft.send(
        { number: late.next, values },
        clearAll,
        winner === undefined ? restore : undefined,
      ),
    );
  };

  const saveResult = async () => {
    if (waiting || refused()) return;
    if ((match.sheet === 'FINAL' || match.sheet === 'VERSUS') && !editing) {
      const missing = match.sides.filter((side) => parsed(side.id) === null).map(label);
      if (!(await confirmMissing(missing))) return;
    }
    await save(setWinner ?? undefined);
  };

  // Cómo va cada uno, en la misma fila donde se le apunta.
  const scored = !editing && !isSingleShot(match.sheet, match.rules);
  const balance = match.sides.reduce((total, side) => total + (parsed(side.id) || 0), 0);
  const unbalanced = mode === 'CHIPS' && balance !== 0;
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <p className="board-round-title">
        {editing && (!closed || onDone)
          ? correctionTitle(match, editing)
          : mode === 'CHIPS'
            ? 'Lo que gana o pierde cada uno'
            : mode === 'COUNTDOWN'
              ? `Ronda ${late.next}: puntos que hace cada uno`
              : match.sheet === 'FINAL'
                ? 'Puntos de cada uno al acabar'
                : match.sheet === 'VERSUS'
                  ? 'Marcador'
                  : match.sheet === 'SETS'
                    ? `Juego ${match.state.currentSet ?? 1}: puntos de esta mano`
                    : `Ronda ${late.next}`}
      </p>
      <ul className={`board-points-list${scored ? ' is-scored' : ''}`}>
        {match.sides.map((side, index) => {
          const out = !alive.includes(side);
          return (
            <li
              key={side.id}
              className={
                [
                  out && 'is-out',
                  scored && match.state.leaderSideIds.includes(side.id) && 'is-leader',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            >
              <span className="board-points-name">
                <SideFaces side={side} size={36} />
                <span>
                  <span className="board-points-who">{label(side)}</span>
                  {scored && <SideStatus match={match} side={side} />}
                </span>
              </span>
              {scored && <SideTotal match={match} side={side} label={label(side)} />}
              <span className="board-points-field">
                <button
                  type="button"
                  disabled={closed}
                  className={`board-sign${(points[side.id] ?? '').trim().startsWith('-') ? ' is-negative' : ''}`}
                  aria-label={`Cambiar el signo de ${label(side)}`}
                  onClick={() => invertSign(side.id)}
                >
                  ±
                </button>
                <input
                  ref={(element) => {
                    inputs.current[index] = element;
                  }}
                  className="glass-input board-points-input"
                  inputMode="numeric"
                  enterKeyHint={index === match.sides.length - 1 ? 'done' : 'next'}
                  aria-label={`Puntos de ${label(side)}`}
                  aria-invalid={(warned && Number.isNaN(parsed(side.id))) || undefined}
                  value={points[side.id] ?? ''}
                  readOnly={closed}
                  placeholder={out ? 'fuera' : '0'}
                  onChange={(event) =>
                    setPoints((current) => ({
                      ...current,
                      [side.id]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || closed) return;
                    event.preventDefault();
                    const next = inputs.current[index + 1];
                    if (next) next.focus();
                    else if (anyPoints) void saveResult();
                  }}
                />
              </span>
              {match.sheet === 'SETS' && (
                <button
                  type="button"
                  className={`glass-btn create-league-small-btn${setWinner === side.id ? ' primary-btn' : ''}`}
                  disabled={waiting || sending.has(side.id) || closed}
                  aria-pressed={editing ? setWinner === side.id : undefined}
                  onClick={(event) => {
                    // Corrigiendo se marca y se guarda con «Guardar corrección», como lo demás.
                    if (editing)
                      return setSetWinner((current) => (current === side.id ? null : side.id));
                    // El segundo toque apuntaría otro juego.
                    ignoreDoubleTap(event);
                    const entry = late.next;
                    void sending
                      .run(side.id, () => save(side.id))
                      .then((ok) => ok && onInstantWin?.(label(side), entry));
                  }}
                  title="Gana el juego de golpe (órdago, leg…)"
                >
                  Gana el juego
                </button>
              )}
              {extrasOpen && (
                <RoundCounters
                  match={match}
                  sideId={side.id}
                  sideName={label(side)}
                  counters={counters}
                  disabled={closed}
                />
              )}
            </li>
          );
        })}
      </ul>
      <CountersToggle
        match={match}
        open={extrasOpen}
        onToggle={() => setExtrasOpen((open) => !open)}
      />
      {warned && wrong >= 0 && (
        <p className="poker-note board-unbalanced" role="alert">
          {notWhole(points[match.sides[wrong].id])}
        </p>
      )}
      {notice && <KeptDraft text={notice} onClear={onDone ?? clear} />}
      {!closed && (
        <EntryButtons
          saveLabel={
            match.sheet === 'FINAL' || match.sheet === 'VERSUS' ? 'Guardar resultado' : 'Apuntar'
          }
          editing={!!editing}
          disabled={waiting || unbalanced || (!anyPoints && setWinner === null && !counters.any)}
          onSave={() => void saveResult()}
          onCancel={onDone}
        />
      )}
      {mode === 'COUNTDOWN' && match.rules.atTarget !== 'OUT' && (
        <p className="poker-note">
          {match.sides.some((side) => {
            const left =
              (match.rules.start ?? 0) -
              (match.state.sides.find((item) => item.sideId === side.id)?.total ?? 0);
            return (parsed(side.id) ?? 0) > left;
          })
            ? 'Quien se pasa de cero no resta nada en esta ronda.'
            : 'Gana quien llega justo a cero; quien se pasa no resta nada en esa ronda.'}
        </p>
      )}
      {mode === 'CHIPS' && (
        <p className={`poker-note${unbalanced ? ' board-unbalanced' : ''}`} role="status">
          {!anyPoints
            ? 'Lo que se pierde va en negativo (botón ±). Entre todos tiene que dar cero.'
            : unbalanced
              ? balance > 0
                ? `Sobran ${balance}: entre todos tiene que dar cero.`
                : `Faltan ${-balance}: entre todos tiene que dar cero.`
              : 'Cuadra: lo que ganan unos lo pierden otros.'}
        </p>
      )}
    </section>
  );
}
