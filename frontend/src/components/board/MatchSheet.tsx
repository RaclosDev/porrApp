import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { celebrate } from '../../utils/celebrate';
import { undoToast } from '../../utils/undoToast';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import type {
  BoardEntry,
  BoardMatch,
  BoardSide,
  BoardSideState,
  BoardValue,
} from '../../services/endpoints/board';
import { PokerAvatar } from '../poker/PokerFaces';
import { PlaceBadge } from '../poker/PokerHistory';
import PokerPodium from '../poker/PokerPodium';
import FieldInput from './FieldInput';
import ShownTotal from './ShownTotal';
import {
  bidPoints,
  entryLabel,
  formatDay,
  formatTime,
  isSingleShot,
  pointsLabel,
  rulesSummary,
  shownTotal,
  sideName,
  winnerText,
} from './boardFormat';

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
  saveFields: (
    fields: Record<string, string>,
    sideFields: Record<number, Record<string, string>>,
  ) => void;
  regroup?: () => void;
}

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  actions?: SheetActions;
}

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/**
 * La hoja de una partida, para cualquiera de las siete formas de apuntar: marcador arriba con el líder
 * y lo que le falta a cada uno, cómo apuntar lo siguiente, los apuntes hechos (tocar uno lo corrige) y,
 * al acabar, el podio. Todos los cálculos vienen del servidor.
 */
export default function MatchSheet({ match, names, actions }: Props) {
  const playing = match.status === 'PLAYING';
  const editable = !!actions && match.canEdit && playing;
  const state = (sideId: number): BoardSideState | undefined =>
    match.state.sides.find((side) => side.sideId === sideId);
  const label = (side: BoardSide) => sideName(side, (id) => names.get(id) ?? '?');
  const roundFields = (match.rules.fields ?? []).filter((field) => field.scope === 'ROUND');
  const single = isSingleShot(match.sheet, match.rules);
  // «Gana el juego» apunta de un toque: unos segundos para deshacerlo si fue sin querer.
  const [undoWin, setUndoWin] = useState<string | null>(null);
  useEffect(() => {
    if (!undoWin) return;
    const timer = window.setTimeout(() => setUndoWin(null), 8000);
    return () => window.clearTimeout(timer);
  }, [undoWin]);
  // Al terminarse la partida mientras se mira, papelitos desde el cromo del primero (O6): una vez
  // por partida y solo si el primer puesto es de un único lado.
  const wasPlaying = useRef(playing);
  useEffect(() => {
    const justFinished = wasPlaying.current && !playing;
    wasPlaying.current = playing;
    if (!justFinished) return;
    if (match.sides.filter((side) => side.placement === 1).length !== 1) return;
    celebrate({
      key: `board-match-${match.id}`,
      from: document.querySelector('.board-sheet .ranking-podium-place-1 .sticker'),
    });
  }, [playing, match.id, match.sides]);
  // «Enlace para mirar» dice «Copiado» 2 s tras copiar.
  const [copied, copiedFlag] = useCopiedFlag<'watch'>();
  const mode = match.rules.mode ?? null;
  const manual = match.rules.leagueSystem === 'MANUAL';
  const pointsSheet = match.sheet === 'ROUND_POINTS' || match.sheet === 'SETS';
  const leaderTotal = useMemo(() => {
    const leaders = match.state.sides.filter((side) =>
      match.state.leaderSideIds.includes(side.sideId),
    );
    return leaders[0]?.total ?? null;
  }, [match.state]);

  const ranked = [...match.sides].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  // En el cromo del podio: lo que hizo en la partida y los puntos de liga que se lleva.
  const resultValue = (side: BoardSide) => {
    const points = `+${pointsLabel(side.leaguePoints ?? 0)}`;
    if (match.sheet === 'WINNER') return side.leaguePoints ? points : '';
    if (match.sheet === 'COOP') return side.placement === 1 ? `Ganado · ${points}` : 'Perdido';
    if (mode === 'ELIMINATION') return side.leaguePoints ? points : '';
    const total = shownTotal(match.rules, state(side.id)?.total ?? 0);
    // Quien no suma en la liga solo enseña lo que hizo en la partida.
    return side.leaguePoints ? `${total} · ${points}` : total;
  };

  return (
    <div className="board-sheet">
      <header className="board-sheet-head">
        <p className="board-sheet-meta first-letter:uppercase">
          {formatDay(match.playedOn)} · partida {match.number}
          {match.tournamentRound ? ` · ronda ${match.tournamentRound} del torneo` : ''}
        </p>
        <p className="poker-note">{rulesSummary(match.sheet, match.rules)}</p>
      </header>

      {playing && (
        <ol className="board-score" aria-label="Marcador">
          {match.sides.map((side) => {
            const sideState = state(side.id);
            const leader = match.state.leaderSideIds.includes(side.id);
            const diff =
              pointsSheet &&
              (!mode || mode === 'BIDS') &&
              match.sheet === 'ROUND_POINTS' &&
              leaderTotal !== null &&
              sideState &&
              !leader
                ? sideState.total - leaderTotal
                : null;
            return (
              <li
                key={side.id}
                className={`board-score-side${leader ? ' is-leader' : ''}${sideState?.eliminated ? ' is-out' : ''}`}
              >
                <span className="board-score-faces">
                  {side.playerIds.map((id) => (
                    <PokerAvatar
                      key={id}
                      playerId={id}
                      name={names.get(id) ?? '?'}
                      size={40}
                      zoomable
                    />
                  ))}
                </span>
                <span className="board-score-name">{label(side)}</span>
                <span
                  className={`board-score-total${mode === 'ELIMINATION' ? ' is-word' : ''}`}
                  aria-label={`${label(side)}: ${sideState?.total ?? 0}`}
                >
                  {mode === 'ELIMINATION' ? (
                    sideState?.eliminated ? (
                      'Fuera'
                    ) : (
                      'En pie'
                    )
                  ) : (
                    <ShownTotal rules={match.rules} total={sideState?.total ?? 0} />
                  )}
                </span>
                <span className="board-score-sub">
                  {match.sheet === 'SETS' && sideState && (
                    <>
                      {sideState.current}
                      {match.rules.setPoints ? ` / ${match.rules.setPoints}` : ''} en este juego
                    </>
                  )}
                  {mode === 'ELIMINATION' &&
                    sideState?.eliminated &&
                    `${sideState.placement}.º puesto`}
                  {mode === 'COUNTDOWN' &&
                    (sideState?.eliminated ? 'Fuera' : `de ${match.rules.start ?? '?'}`)}
                  {!mode && match.sheet === 'ROUND_POINTS' && sideState?.eliminated && 'Fuera'}
                  {!mode &&
                    match.sheet === 'ROUND_POINTS' &&
                    playing &&
                    !sideState?.eliminated &&
                    sideState?.toTarget !== null &&
                    sideState?.toTarget !== undefined &&
                    (match.rules.atTarget === 'OUT'
                      ? `Le quedan ${sideState.toTarget}`
                      : sideState.toTarget > 0
                        ? `Le faltan ${sideState.toTarget}`
                        : '¡Objetivo!')}
                  {(match.sheet === 'ROUND_WINS' || match.sheet === 'VERSUS') &&
                    match.rules.target &&
                    sideState &&
                    `de ${match.rules.target}`}
                  {diff !== null && diff !== 0 && (
                    <span className="board-diff">{signed(diff)}</span>
                  )}
                  {!playing && side.leaguePoints !== null && (
                    <span className="board-points">+{side.leaguePoints} liga</span>
                  )}
                </span>
                {mode !== 'BIDS' && Object.entries(sideState?.extras ?? {}).length > 0 && (
                  <span className="board-score-extras">
                    {Object.entries(sideState?.extras ?? {}).map(([key, amount]) => (
                      <span key={key}>
                        {roundFields.find((field) => field.key === key)?.label ?? key}: {amount}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {!playing && (
        <section className="board-result" aria-label="Resultado">
          <p className="marker-ink board-result-headline">{winnerText(match, names)}</p>
          <PokerPodium
            label="Podio de la partida"
            places={ranked.slice(0, 3).map((side) => ({
              playerId: side.playerIds[0],
              place: side.placement ?? undefined,
              name: label(side),
              value: resultValue(side),
              faces: side.playerIds.map((id, index) => ({
                playerId: id,
                name: side.playerNames[index] ?? '?',
              })),
            }))}
          />
          {ranked.length > 3 && (
            <ol className="board-rest" start={4}>
              {ranked.slice(3).map((side) => (
                <li key={side.id}>
                  <span className="poker-player">
                    <PlaceBadge place={side.placement ?? 0} />
                    <PokerAvatar
                      playerId={side.playerIds[0]}
                      name={label(side)}
                      size={28}
                      zoomable
                    />
                    {label(side)}
                  </span>
                  <span>{resultValue(side)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {editable && match.state.finished && !single && !manual && (
        <div className="board-banner panel-in" role="status">
          <span>
            {(() => {
              if (match.state.reason === 'ROUNDS') return 'Ya se han jugado todas las rondas.';
              const standing = match.sides.filter((side) => !state(side.id)?.eliminated);
              const who =
                match.state.reason === 'LAST_STANDING'
                  ? standing
                  : match.sides.filter((side) => match.state.leaderSideIds.includes(side.id));
              const several = who.length > 1 || who.some((side) => side.playerIds.length > 1);
              const names = who.map(label).join(' y ');
              if (match.state.reason === 'LAST_STANDING') {
                return who.length === 1
                  ? `Solo ${several ? 'quedan' : 'queda'} ${names} en pie.`
                  : 'Solo queda uno en pie.';
              }
              return `${names || 'Alguien'} ${several ? 'han' : 'ha'} llegado al objetivo.`;
            })()}
          </span>
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={actions.busy}
            onClick={() => actions.finish()}
          >
            Terminar partida
          </button>
        </div>
      )}

      {editable &&
        !(single && manual && match.entries.length > 0) &&
        // Con la partida ya decidida solo queda terminarla (o corregir un apunte de la lista).
        !(match.state.finished && !single) && (
          <EntryInput match={match} label={label} actions={actions} onInstantWin={setUndoWin} />
        )}

      {editable && undoWin && match.entries.length > 0 && (
        <p className="board-undo panel-in" role="status">
          <span>
            Juego para <strong>{undoWin}</strong>.
          </span>
          <button
            type="button"
            disabled={actions.busy}
            onClick={() => {
              const last = match.entries[match.entries.length - 1];
              setUndoWin(null);
              void actions.remove(last.id);
            }}
          >
            Deshacer
          </button>
          <i
            className="undo-toast-timer"
            aria-hidden="true"
            style={{ animationDuration: '8000ms' }}
          />
        </p>
      )}

      {editable && manual && match.entries.length > 0 && (
        <ManualPoints match={match} label={label} actions={actions} />
      )}

      {match.entries.length > 0 &&
        !(single && !playing && match.entries.length === 1 && match.sheet !== 'FINAL') && (
          <EntryList match={match} label={label} actions={editable ? actions : undefined} />
        )}

      <FieldsPanel match={match} label={label} actions={actions} />

      {actions && (
        <div className="tracker-actions board-sheet-actions">
          {playing &&
            match.canEdit &&
            match.entries.length > 0 &&
            !match.state.finished &&
            !manual && (
              <button
                type="button"
                className="glass-btn"
                disabled={actions.busy}
                onClick={() => actions.finish()}
              >
                Terminar partida
              </button>
            )}
          {!playing && (
            <>
              <button
                type="button"
                className="glass-btn primary-btn"
                disabled={actions.busy}
                onClick={actions.rematch}
              >
                Revancha
              </button>
              <button type="button" className="glass-btn" onClick={actions.newGame}>
                Otro juego
              </button>
              <button type="button" className="glass-btn" onClick={actions.share}>
                Compartir
              </button>
            </>
          )}
          {!playing && match.canReopen && (
            <button
              type="button"
              className="glass-btn"
              disabled={actions.busy}
              onClick={actions.reopen}
            >
              Reabrir
            </button>
          )}
          {playing && match.watchToken && (
            <button
              type="button"
              className="glass-btn"
              onClick={async () => {
                if ((await actions.watchLink()) === true) copiedFlag('watch');
              }}
            >
              {copied === 'watch' ? (
                <span className="icon-swap">
                  <Check size={16} strokeWidth={2.25} aria-hidden="true" /> Copiado
                </span>
              ) : (
                'Enlace para mirar'
              )}
            </button>
          )}
          {playing && actions.regroup && match.entries.length === 0 && match.sides.length > 1 && (
            <button type="button" className="glass-btn" onClick={actions.regroup}>
              {match.rules.teams === 'FACTIONS' ? 'Cambiar bandos' : 'Cambiar equipos'}
            </button>
          )}
          {match.canDelete && (
            <button
              type="button"
              className="glass-btn danger-btn"
              disabled={actions.busy}
              onClick={actions.deleteMatch}
            >
              {playing ? 'Quitar partida' : 'Borrar partida'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---- Apuntar ----

interface InputProps {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions: SheetActions;
  /** Si se corrige un apunte, sus valores; si no, se apunta uno nuevo. */
  editing?: BoardEntry;
  onDone?: () => void;
  /** «Gana el juego» apuntado de un toque: quién se lo lleva, para ofrecer deshacerlo. */
  onInstantWin?: (name: string) => void;
}

function EntryInput({ match, label, actions, editing, onDone, onInstantWin }: InputProps) {
  const initial = (sideId: number) => editing?.values.find((value) => value.sideId === sideId);
  // Un juego ganado de golpe se guarda como «ganó» con la mano a cero: al corregirlo, eso es lo que se ve.
  const instantWinner =
    match.sheet === 'SETS' &&
    editing &&
    editing.values.every((value) => !value.points) &&
    editing.values.find((value) => value.won)?.sideId;
  const [setWinner, setSetWinner] = useState<number | null>(instantWinner || null);
  const [points, setPoints] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      match.sides.map((side) => [
        side.id,
        instantWinner ? '' : (initial(side.id)?.points?.toString() ?? ''),
      ]),
    ),
  );
  const [extras, setExtras] = useState<Record<number, Record<string, number>>>(() =>
    Object.fromEntries(
      match.sides.map((side) => [side.id, { ...(initial(side.id)?.extras ?? {}) }]),
    ),
  );
  const [coopWon, setCoopWon] = useState<boolean | null>(null);
  const mode = match.rules.mode ?? null;
  // Tiempo: minutos y segundos de cada lado, que se guardan en segundos.
  const [times, setTimes] = useState<Record<number, { m: string; s: string }>>(() =>
    Object.fromEntries(
      match.sides.map((side) => {
        const saved = initial(side.id)?.points;
        return [
          side.id,
          saved === null || saved === undefined
            ? { m: '', s: '' }
            : { m: String(Math.floor(saved / 60)), s: String(saved % 60) },
        ];
      }),
    ),
  );
  // Bazas y categorías: un número por lado y dato.
  const [cells, setCells] = useState<Record<number, Record<string, string>>>(() =>
    Object.fromEntries(
      match.sides.map((side) => [
        side.id,
        Object.fromEntries(
          Object.entries(initial(side.id)?.extras ?? {}).map(([key, amount]) => [
            key,
            String(amount),
          ]),
        ),
      ]),
    ),
  );
  const faceName = (id: number) =>
    match.sides
      .flatMap((side) => side.playerIds.map((pid, i) => [pid, side.playerNames[i]] as const))
      .find(([pid]) => pid === id)?.[1] ?? '?';
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const roundFields = (match.rules.fields ?? []).filter((field) => field.scope === 'ROUND');
  const alive = match.sides.filter(
    (side) => !match.state.sides.find((s) => s.sideId === side.id)?.eliminated,
  );

  const reset = () => {
    setPoints(Object.fromEntries(match.sides.map((side) => [side.id, ''])));
    setExtras(Object.fromEntries(match.sides.map((side) => [side.id, {}])));
    setCoopWon(null);
    setTimes(Object.fromEntries(match.sides.map((side) => [side.id, { m: '', s: '' }])));
    setCells(Object.fromEntries(match.sides.map((side) => [side.id, {}])));
    inputs.current[0]?.focus();
  };

  const send = async (values: BoardValue[]) => {
    const ok = editing ? await actions.edit(editing.id, values) : await actions.add(values);
    if (ok) {
      if (onDone) onDone();
      else reset();
    }
    return ok;
  };

  const parsed = (sideId: number) => {
    const text = (points[sideId] ?? '').replace(',', '.').trim();
    if (text === '' || text === '-') return null;
    const value = Number(text);
    return Number.isFinite(value) ? Math.round(value) : null;
  };

  const withExtras = (sideId: number) => {
    const own = extras[sideId] ?? {};
    return Object.keys(own).length ? own : null;
  };

  const pointsValues = (winner?: number): BoardValue[] =>
    match.sides.map((side) => ({
      sideId: side.id,
      points: parsed(side.id) ?? (match.sheet === 'FINAL' || match.sheet === 'VERSUS' ? null : 0),
      won: side.id === winner,
      extras: withExtras(side.id),
    }));

  const winnerValues = (winner: number): BoardValue[] =>
    match.sides.map((side) => ({
      sideId: side.id,
      won: side.id === winner,
      extras: withExtras(side.id),
    }));

  const anyPoints = match.sides.some((side) => parsed(side.id) !== null);
  const invertSign = (sideId: number) =>
    setPoints((current) => {
      const text = current[sideId] ?? '';
      return { ...current, [sideId]: text.startsWith('-') ? text.slice(1) : `-${text}` };
    });

  const counters = (side: BoardSide) =>
    roundFields.length > 0 && (
      <span className="board-counters">
        {roundFields.map((field) => {
          const amount = extras[side.id]?.[field.key] ?? 0;
          const change = (delta: number) =>
            setExtras((current) => {
              const own = { ...(current[side.id] ?? {}) };
              const next = Math.max(0, amount + delta);
              if (next === 0) delete own[field.key];
              else own[field.key] = next;
              return { ...current, [side.id]: own };
            });
          return (
            <span key={field.key} className="board-counter">
              <button
                type="button"
                aria-label={`Quitar ${field.label} a ${label(side)}`}
                onClick={() => change(-1)}
              >
                −
              </button>
              <span>
                {field.label} {amount > 0 ? amount : ''}
              </span>
              <button
                type="button"
                aria-label={`Sumar ${field.label} a ${label(side)}`}
                onClick={() => change(1)}
              >
                +
              </button>
            </span>
          );
        })}
      </span>
    );

  const title = editing
    ? `Corregir ${entryLabel(match.sheet).toLowerCase()} ${editing.number}`
    : null;

  const cell = (sideId: number, key: string) => {
    const text = (cells[sideId]?.[key] ?? '').trim();
    if (text === '' || text === '-') return null;
    const value = Number(text);
    return Number.isFinite(value) ? Math.round(value) : null;
  };
  const setCell = (sideId: number, key: string, text: string) =>
    setCells((current) => ({
      ...current,
      [sideId]: { ...(current[sideId] ?? {}), [key]: text.replace(/[^\d-]/g, '') },
    }));
  const face = (side: BoardSide, size: number) => (
    <span className="board-score-faces">
      {side.playerIds.map((id) => (
        <PokerAvatar key={id} playerId={id} name={faceName(id)} size={size} />
      ))}
    </span>
  );
  const cancel = onDone && (
    <button type="button" className="glass-btn" onClick={onDone}>
      Cancelar
    </button>
  );

  // Orden de caída: un toque en quien cae; los que siguen suman uno.
  if (mode === 'ELIMINATION') {
    const fall = async (fallen: number) => {
      const entryNumber = match.entries.length + 1;
      const saved = await send(
        match.sides.map((side) => ({
          sideId: side.id,
          points: alive.includes(side) && side.id !== fallen ? 1 : 0,
          won: false,
          extras: null,
        })),
      );
      const fallenSide = match.sides.find((side) => side.id === fallen);
      // La caída se apunta al momento; el aviso la deshace si siguiera siendo la última (T13).
      if (saved && fallenSide && actions.removeLast) {
        const removeLast = actions.removeLast;
        undoToast(`Cae ${label(fallenSide)}`, async () => {
          await removeLast(entryNumber);
        });
      }
    };
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">¿Quién cae?</p>
        <div className="board-winner-grid">
          {alive.map((side) => (
            <button
              key={side.id}
              type="button"
              className="glass-btn board-winner-btn"
              disabled={actions.busy}
              onClick={() => void fall(side.id)}
            >
              {face(side, 36)}
              {label(side)}
            </button>
          ))}
        </div>
        <p className="poker-note">Gana el último que quede en pie.</p>
      </section>
    );
  }

  // Bazas pedidas: lo que pide y lo que hace cada uno; los puntos salen solos.
  if (mode === 'BIDS') {
    const round = (side: BoardSide) => {
      const bid = cell(side.id, 'bid');
      const made = cell(side.id, 'made');
      return bid === null || made === null ? null : { bid, made, points: bidPoints(bid, made) };
    };
    const complete = match.sides.every((side) => round(side) !== null);
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">{title ?? `Ronda ${match.entries.length + 1}`}</p>
        <ul className="board-points-list board-bids">
          {match.sides.map((side) => {
            const result = round(side);
            return (
              <li key={side.id}>
                <span className="board-points-name">
                  {face(side, 32)}
                  {label(side)}
                </span>
                <span className="board-bid-fields">
                  {(['bid', 'made'] as const).map((key) => (
                    <label key={key}>
                      <span>{key === 'bid' ? 'Pide' : 'Hace'}</span>
                      <input
                        className="glass-input board-small-input"
                        inputMode="numeric"
                        aria-label={`Bazas que ${key === 'bid' ? 'pide' : 'hace'} ${label(side)}`}
                        value={cells[side.id]?.[key] ?? ''}
                        onChange={(event) =>
                          setCell(side.id, key, event.target.value.replace('-', ''))
                        }
                      />
                    </label>
                  ))}
                  <strong
                    className={`board-bid-points${result && result.points < 0 ? ' is-miss' : ''}`}
                  >
                    {result ? signed(result.points) : '·'}
                  </strong>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="tracker-actions">
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={actions.busy || !complete}
            onClick={() =>
              void send(
                match.sides.map((side) => {
                  const result = round(side);
                  return {
                    sideId: side.id,
                    points: result?.points ?? 0,
                    won: false,
                    extras: { bid: result?.bid ?? 0, made: result?.made ?? 0 },
                  };
                }),
              )
            }
          >
            {editing ? 'Guardar corrección' : 'Apuntar ronda'}
          </button>
          {cancel}
        </div>
      </section>
    );
  }

  // Por categorías: los puntos de cada apartado; la suma es el resultado.
  if (mode === 'CATEGORIES') {
    const sum = (side: BoardSide) =>
      roundFields.reduce((total, field) => total + (cell(side.id, field.key) ?? 0), 0);
    const any = match.sides.some((side) =>
      roundFields.some((field) => cell(side.id, field.key) !== null),
    );
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">{title ?? 'Puntos de cada apartado'}</p>
        <div className="tracker-table-wrap">
          <table className="tracker-table board-category-table">
            <thead>
              <tr>
                <th scope="col">Apartado</th>
                {match.sides.map((side) => (
                  <th key={side.id} scope="col" className="is-num">
                    {face(side, 28)}
                    <span>{label(side)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {roundFields.map((field) => (
                <tr key={field.key}>
                  <th scope="row">{field.label}</th>
                  {match.sides.map((side) => (
                    <td key={side.id} className="is-num">
                      <input
                        className="glass-input board-small-input"
                        inputMode="numeric"
                        aria-label={`${field.label} de ${label(side)}`}
                        value={cells[side.id]?.[field.key] ?? ''}
                        placeholder="0"
                        onChange={(event) => setCell(side.id, field.key, event.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num board-category-total">
                    {sum(side)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="tracker-actions">
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={actions.busy || !any}
            onClick={() =>
              void send(
                match.sides.map((side) => ({
                  sideId: side.id,
                  points: sum(side),
                  won: false,
                  extras: Object.fromEntries(
                    roundFields.map((field) => [field.key, cell(side.id, field.key) ?? 0]),
                  ),
                })),
              )
            }
          >
            {editing ? 'Guardar corrección' : 'Guardar resultado'}
          </button>
          {cancel}
        </div>
      </section>
    );
  }

  // Tiempo: minutos y segundos de cada uno; gana el más rápido.
  if (mode === 'TIME') {
    const seconds = (sideId: number) => {
      const own = times[sideId] ?? { m: '', s: '' };
      if (own.m.trim() === '' && own.s.trim() === '') return null;
      const value = Number(own.m || 0) * 60 + Number(own.s || 0);
      return Number.isFinite(value) ? Math.round(value) : null;
    };
    const complete = match.sides.every((side) => seconds(side.id) !== null);
    const setTime = (sideId: number, part: 'm' | 's', text: string) =>
      setTimes((current) => ({
        ...current,
        [sideId]: { ...(current[sideId] ?? { m: '', s: '' }), [part]: text.replace(/\D/g, '') },
      }));
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">{title ?? 'Tiempo de cada uno'}</p>
        <ul className="board-points-list">
          {match.sides.map((side) => (
            <li key={side.id}>
              <span className="board-points-name">
                {face(side, 32)}
                {label(side)}
              </span>
              <span className="board-bid-fields">
                {(['m', 's'] as const).map((part) => (
                  <label key={part}>
                    <input
                      className="glass-input board-small-input"
                      inputMode="numeric"
                      aria-label={`${part === 'm' ? 'Minutos' : 'Segundos'} de ${label(side)}`}
                      value={times[side.id]?.[part] ?? ''}
                      placeholder="0"
                      onChange={(event) => setTime(side.id, part, event.target.value)}
                    />
                    <span>{part === 'm' ? 'min' : 's'}</span>
                  </label>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <div className="tracker-actions">
          <button
            type="button"
            className="glass-btn primary-btn"
            disabled={actions.busy || !complete}
            onClick={() =>
              void send(
                match.sides.map((side) => ({
                  sideId: side.id,
                  points: seconds(side.id),
                  won: false,
                  extras: null,
                })),
              )
            }
          >
            {editing ? 'Guardar corrección' : 'Guardar resultado'}
          </button>
          {cancel}
        </div>
      </section>
    );
  }

  // Un toque en quien gana: ganador, rondas ganadas y enfrentamientos al mejor de N.
  if (
    match.sheet === 'WINNER' ||
    match.sheet === 'ROUND_WINS' ||
    (match.sheet === 'VERSUS' && match.rules.target)
  ) {
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">
          {title ??
            (match.sheet === 'WINNER'
              ? '¿Quién ha ganado?'
              : `¿Quién gana ${match.sheet === 'VERSUS' ? 'esta partida' : 'esta ronda'}?`)}
        </p>
        <div className="board-winner-grid">
          {match.sides.map((side) => (
            <div key={side.id} className="board-winner-cell">
              <button
                type="button"
                className="glass-btn board-winner-btn"
                disabled={actions.busy}
                onClick={() => void send(winnerValues(side.id))}
              >
                <span className="board-score-faces">
                  {side.playerIds.map((id) => (
                    <PokerAvatar key={id} playerId={id} name={faceName(id)} size={36} />
                  ))}
                </span>
                {label(side)}
              </button>
              {counters(side)}
            </div>
          ))}
        </div>
        {onDone && (
          <button type="button" className="glass-btn" onClick={onDone}>
            Cancelar
          </button>
        )}
      </section>
    );
  }

  if (match.sheet === 'COOP') {
    const side = match.sides[0];
    return (
      <section className="board-input" aria-label="Apuntar">
        <p className="board-label">{title ?? '¿Cómo ha ido?'}</p>
        <div className="board-winner-grid">
          <button
            type="button"
            aria-pressed={coopWon === true}
            className={`glass-btn board-winner-btn${coopWon === true ? ' is-on' : ''}`}
            onClick={() => setCoopWon(true)}
          >
            Hemos ganado
          </button>
          <button
            type="button"
            aria-pressed={coopWon === false}
            className={`glass-btn board-winner-btn${coopWon === false ? ' is-on' : ''}`}
            onClick={() => setCoopWon(false)}
          >
            Hemos perdido
          </button>
        </div>
        <label className="board-label">
          Puntuación o nivel (opcional)
          <input
            className="glass-input"
            inputMode="numeric"
            value={points[side.id] ?? ''}
            onChange={(event) => setPoints({ [side.id]: event.target.value })}
          />
        </label>
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={actions.busy || coopWon === null}
          onClick={() =>
            void send([
              { sideId: side.id, points: parsed(side.id), won: coopWon === true, extras: null },
            ])
          }
        >
          Guardar resultado
        </button>
      </section>
    );
  }

  // Puntos por lado: puntos por ronda, por juegos, resultado final y enfrentamiento con marcador.
  const visible = match.sides;
  // Marcador a la vista del dedo: con el móvil en la mano, el de arriba se queda fuera de pantalla.
  const miniScore =
    !editing && match.entries.length > 0
      ? match.sides
          .map((side) => {
            const own = match.state.sides.find((item) => item.sideId === side.id);
            return `${label(side)} ${match.sheet === 'SETS' ? (own?.total ?? 0) : shownTotal(match.rules, own?.total ?? 0)}`;
          })
          .join(' · ')
      : null;
  const balance = match.sides.reduce((total, side) => total + (parsed(side.id) ?? 0), 0);
  const unbalanced = mode === 'CHIPS' && balance !== 0;
  return (
    <section className="board-input" aria-label="Apuntar">
      {miniScore && (
        <p className="board-mini-score" aria-label="Cómo va">
          {miniScore}
        </p>
      )}
      <p className="board-label">
        {title ??
          (mode === 'CHIPS'
            ? 'Lo que gana o pierde cada uno'
            : mode === 'COUNTDOWN'
              ? `Ronda ${match.entries.length + 1}: puntos que hace cada uno`
              : match.sheet === 'FINAL'
                ? 'Puntos de cada uno al acabar'
                : match.sheet === 'VERSUS'
                  ? 'Marcador'
                  : match.sheet === 'SETS'
                    ? `Juego ${match.state.currentSet ?? 1}: puntos de esta mano`
                    : `Ronda ${match.entries.length + 1}`)}
      </p>
      <ul className="board-points-list">
        {visible.map((side, index) => {
          const out = !alive.includes(side);
          return (
            <li key={side.id} className={out ? 'is-out' : undefined}>
              <span className="board-points-name">
                <span className="board-score-faces">
                  {side.playerIds.map((id) => (
                    <PokerAvatar key={id} playerId={id} name={faceName(id)} size={32} />
                  ))}
                </span>
                {label(side)}
              </span>
              <span className="board-points-field">
                <button
                  type="button"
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
                  enterKeyHint={index === visible.length - 1 ? 'done' : 'next'}
                  aria-label={`Puntos de ${label(side)}`}
                  value={points[side.id] ?? ''}
                  placeholder={out ? 'fuera' : '0'}
                  onChange={(event) =>
                    setPoints((current) => ({
                      ...current,
                      [side.id]: event.target.value.replace(/[^\d,.-]/g, ''),
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    const next = inputs.current[index + 1];
                    if (next) next.focus();
                    else if (anyPoints) void send(pointsValues());
                  }}
                />
              </span>
              {match.sheet === 'SETS' && (
                <button
                  type="button"
                  className={`glass-btn create-league-small-btn${setWinner === side.id ? ' is-on' : ''}`}
                  disabled={actions.busy}
                  aria-pressed={editing ? setWinner === side.id : undefined}
                  onClick={() =>
                    editing
                      ? // Corrigiendo se marca y se guarda con «Guardar corrección», como lo demás.
                        setSetWinner((current) => (current === side.id ? null : side.id))
                      : void send(pointsValues(side.id)).then(
                          (ok) => ok && onInstantWin?.(label(side)),
                        )
                  }
                  title="Gana el juego de golpe (órdago, leg…)"
                >
                  Gana el juego
                </button>
              )}
              {counters(side)}
            </li>
          );
        })}
      </ul>
      <div className="tracker-actions">
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={
            actions.busy ||
            unbalanced ||
            (!anyPoints &&
              setWinner === null &&
              !Object.values(extras).some((own) => Object.keys(own).length))
          }
          onClick={() => void send(pointsValues(setWinner ?? undefined))}
        >
          {editing
            ? 'Guardar corrección'
            : match.sheet === 'FINAL' || match.sheet === 'VERSUS'
              ? 'Guardar resultado'
              : 'Apuntar'}
        </button>
        {onDone && (
          <button type="button" className="glass-btn" onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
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
      {match.sheet === 'FINAL' && !mode && !editing && (
        <p className="poker-note">
          ¿Solo queréis el ganador? Pon 1 punto al que gana y deja el resto vacío.
        </p>
      )}
    </section>
  );
}

// ---- Apuntes hechos ----

function EntryList({
  match,
  label,
  actions,
}: {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions?: SheetActions;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const editingEntry = match.entries.find((entry) => entry.id === editing);
  const mode = match.rules.mode ?? null;
  const categories = (match.rules.fields ?? []).filter((field) => field.scope === 'ROUND');

  // Orden de caída: la lista de quién cayó; solo se deshace la última.
  if (mode === 'ELIMINATION') {
    const out = new Set<number>();
    const falls = match.entries.map((entry) => {
      const fallen = match.sides.filter(
        (side) =>
          !out.has(side.id) && !entry.values.find((value) => value.sideId === side.id)?.points,
      );
      fallen.forEach((side) => out.add(side.id));
      return { entry, fallen };
    });
    const last = match.entries[match.entries.length - 1];
    return (
      <section className="board-entries" aria-label="Apuntes">
        <ol className="board-falls">
          {falls.map(({ entry, fallen }) => (
            <li key={entry.id}>
              <span>{entry.number}.ª caída</span>
              <strong>{fallen.map(label).join(' y ')}</strong>
            </li>
          ))}
        </ol>
        {actions && last && (
          <button
            type="button"
            className="glass-btn create-league-small-btn"
            disabled={actions.busy}
            onClick={() => void actions.remove(last.id)}
          >
            Deshacer la última caída
          </button>
        )}
      </section>
    );
  }

  // Cuenta atrás a cero: apuntes en los que alguien tiró más de lo que le quedaba.
  const busts = new Set<string>();
  if (mode === 'COUNTDOWN' && match.rules.atTarget !== 'OUT' && match.rules.start) {
    const done = new Map<number, number>();
    for (const entry of match.entries) {
      for (const value of entry.values) {
        const before = done.get(value.sideId) ?? 0;
        const points = value.points ?? 0;
        if (before + points > match.rules.start) busts.add(`${entry.id}-${value.sideId}`);
        else done.set(value.sideId, before + points);
      }
    }
  }
  const cell = (entry: BoardEntry, side: BoardSide) => {
    const value = entry.values.find((item) => item.sideId === side.id);
    if (!value) return '';
    if (busts.has(`${entry.id}-${side.id}`)) return `${value.points} · se pasó`;
    if (match.sheet === 'SETS' && entry.values.every((item) => !item.points)) {
      return value.won ? 'Gana el juego' : '–';
    }
    const parts: string[] = [];
    if (mode === 'BIDS') {
      return `${value.extras?.bid ?? 0}/${value.extras?.made ?? 0} · ${signed(value.points ?? 0)}`;
    }
    if (mode === 'TIME' && value.points !== null && value.points !== undefined) {
      return formatTime(value.points);
    }
    if (value.points !== null && value.points !== undefined) parts.push(String(value.points));
    if (value.won) parts.push('✓');
    return parts.join(' ');
  };

  return (
    <section className="board-entries" aria-label="Apuntes">
      <div className="tracker-table-wrap">
        <table className="tracker-table board-entry-table">
          <thead>
            <tr>
              <th scope="col">
                {mode === 'CATEGORIES' ? 'Apartado' : match.sheet === 'SETS' ? 'Juego · mano' : '#'}
              </th>
              {match.sides.map((side) => (
                <th key={side.id} scope="col" className="is-num">
                  {label(side)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mode === 'CATEGORIES' &&
              match.entries.slice(-1).flatMap((entry) =>
                categories.map((field) => (
                  <tr
                    key={field.key}
                    className={actions ? 'is-clickable' : undefined}
                    onClick={actions ? () => setEditing(entry.id) : undefined}
                  >
                    <th scope="row">{field.label}</th>
                    {match.sides.map((side) => (
                      <td key={side.id} className="is-num">
                        {entry.values.find((value) => value.sideId === side.id)?.extras?.[
                          field.key
                        ] ?? 0}
                      </td>
                    ))}
                  </tr>
                )),
              )}
            {match.entries.map((entry) => (
              <tr
                key={entry.id}
                className={actions ? 'is-clickable' : undefined}
                onClick={actions ? () => setEditing(entry.id) : undefined}
              >
                <th scope="row">
                  {mode === 'CATEGORIES'
                    ? 'Total'
                    : match.sheet === 'SETS'
                      ? `J${entry.set ?? ''} · M${entry.number}`
                      : entry.number}
                </th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num">
                    {cell(entry, side)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {match.sheet === 'ROUND_POINTS' && match.entries.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">{mode === 'COUNTDOWN' ? 'Queda' : 'Total'}</th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num board-category-total">
                    <ShownTotal
                      rules={match.rules}
                      total={match.state.sides.find((item) => item.sideId === side.id)?.total ?? 0}
                    />
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {actions && (
        <p className="poker-note">
          {match.entries.length === 1 && isSingleShot(match.sheet, match.rules)
            ? 'Toca el resultado para cambiarlo.'
            : 'Toca un apunte para corregirlo.'}
        </p>
      )}
      {actions && editingEntry && (
        <div
          className="board-edit panel-in"
          ref={(element) => element?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })}
        >
          <EntryInput
            key={editingEntry.id}
            match={match}
            label={label}
            actions={actions}
            editing={editingEntry}
            onDone={() => setEditing(null)}
          />
          <button
            type="button"
            className="glass-btn danger-btn"
            disabled={actions.busy}
            onClick={() => {
              const removed = editingEntry;
              // Solo el último apunte se puede volver a crear igual (al final de la lista y sin
              // número de juego ni nota); otro se borra sin vuelta atrás, como hasta ahora.
              const restorable =
                removed.id === match.entries[match.entries.length - 1]?.id &&
                match.sheet !== 'SETS' &&
                !removed.note;
              void actions.remove(removed.id).then((ok) => {
                if (!ok) return;
                setEditing(null);
                if (restorable) {
                  undoToast(`Apunte ${removed.number} borrado`, async () => {
                    await actions.add(removed.values);
                  });
                }
              });
            }}
          >
            Borrar este apunte
          </button>
        </div>
      )}
    </section>
  );
}

// ---- Puntos de liga a mano ----

/** En los juegos que reparten los puntos de liga a mano: cuántos se lleva cada lado, y se termina. */
function ManualPoints({
  match,
  label,
  actions,
}: {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions: SheetActions;
}) {
  const [given, setGiven] = useState<Record<number, string>>({});
  return (
    <section className="board-input board-manual" aria-label="Puntos de liga">
      <p className="board-label">Puntos de liga de esta partida</p>
      <ul className="board-points-list">
        {match.sides.map((side) => (
          <li key={side.id}>
            <span className="board-points-name">
              <span className="board-score-faces">
                {side.playerIds.map((id, index) => (
                  <PokerAvatar key={id} playerId={id} name={side.playerNames[index]} size={32} />
                ))}
              </span>
              {label(side)}
            </span>
            <input
              className="glass-input board-points-input"
              inputMode="numeric"
              aria-label={`Puntos de liga de ${label(side)}`}
              value={given[side.id] ?? ''}
              placeholder="0"
              onChange={(event) =>
                setGiven((current) => ({
                  ...current,
                  [side.id]: event.target.value.replace(/\D/g, '').slice(0, 3),
                }))
              }
            />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="glass-btn primary-btn"
        disabled={actions.busy}
        onClick={() =>
          actions.finish(
            Object.fromEntries(match.sides.map((side) => [side.id, Number(given[side.id] || 0)])),
          )
        }
      >
        Repartir y terminar
      </button>
    </section>
  );
}

// ---- Datos extra ----

function FieldsPanel({
  match,
  label,
  actions,
}: {
  match: BoardMatch;
  label: (side: BoardSide) => string;
  actions?: SheetActions;
}) {
  const fields = match.rules.fields ?? [];
  const matchFields = fields.filter((field) => field.scope === 'MATCH');
  const playerFields = fields.filter((field) => field.scope === 'PLAYER');
  const [values, setValues] = useState<Record<string, string>>(match.fields ?? {});
  const [sideValues, setSideValues] = useState<Record<number, Record<string, string>>>(() =>
    Object.fromEntries(match.sides.map((side) => [side.id, { ...side.fields }])),
  );
  const canEdit = !!actions && match.canEdit;
  if (matchFields.length === 0 && playerFields.length === 0) return null;
  const filled =
    Object.values(match.fields ?? {}).some(Boolean) ||
    match.sides.some((side) => Object.values(side.fields).some(Boolean));
  if (!canEdit && !filled) return null;

  return (
    <details className="board-fields" open={canEdit && !filled && match.status === 'PLAYING'}>
      <summary>Datos extra</summary>
      {matchFields.length > 0 && (
        <div className="board-grid-2">
          {matchFields.map((field) => (
            <FieldInput
              key={field.key}
              field={field}
              value={values[field.key] ?? ''}
              disabled={!canEdit}
              onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            />
          ))}
        </div>
      )}
      {playerFields.length > 0 &&
        match.sides.map((side) => (
          <fieldset key={side.id} className="board-fieldset">
            <legend className="board-label">{label(side)}</legend>
            <div className="board-grid-2">
              {playerFields.map((field) => (
                <FieldInput
                  key={field.key}
                  field={{ ...field, key: `${field.key}-${side.id}` }}
                  label={field.label}
                  value={sideValues[side.id]?.[field.key] ?? ''}
                  disabled={!canEdit}
                  onChange={(value) =>
                    setSideValues((current) => ({
                      ...current,
                      [side.id]: { ...(current[side.id] ?? {}), [field.key]: value },
                    }))
                  }
                />
              ))}
            </div>
          </fieldset>
        ))}
      {canEdit && (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          disabled={actions.busy}
          onClick={() => actions.saveFields(values, sideValues)}
        >
          Guardar datos
        </button>
      )}
    </details>
  );
}
