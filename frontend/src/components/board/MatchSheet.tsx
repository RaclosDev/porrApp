import { useEffect, useRef, useState } from 'react';
import './boardExtras.css';
import type { BoardMatch, BoardSide } from '../../services/endpoints/board';
import { celebrate } from '../../utils/celebrate';
import { formatDay, isSingleShot, isSolo, rulesSummary, sideName } from './boardFormat';
import EntryInput from './sheet/EntryInput';
import EntryList from './sheet/EntryList';
import FieldsPanel from './sheet/FieldsPanel';
import ManualPoints from './sheet/ManualPoints';
import SheetButtons from './sheet/SheetButtons';
import SheetResult from './sheet/SheetResult';
import SheetScore from './sheet/SheetScore';
import { entryKey, useDrafts, useFormKey } from './sheet/draft';
import { finishedText } from './sheet/finishedText';
import type { SheetActions } from './sheet/sheetTypes';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  actions?: SheetActions;
}

/**
 * La hoja de una partida, para cualquiera de las siete formas de apuntar: marcador arriba con el líder
 * y lo que le falta a cada uno, cómo apuntar lo siguiente, los apuntes hechos (tocar uno lo corrige) y,
 * al acabar, el podio. Todos los cálculos vienen del servidor.
 */
export default function MatchSheet({ match, names, actions }: Props) {
  const playing = match.status === 'PLAYING';
  const editable = !!actions && match.canEdit && playing;
  const label = (side: BoardSide) => sideName(side, (id) => names.get(id) ?? '?');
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
    if (!justFinished || isSolo(match)) return;
    if (match.sides.filter((side) => side.placement === 1).length !== 1) return;
    celebrate({
      key: `board-match-${match.id}`,
      from: document.querySelector('.board-sheet .ranking-podium-place-1 .sticker'),
    });
  }, [playing, match]);
  const manual = match.rules.leagueSystem === 'MANUAL' && !isSolo(match);
  // Una partida de un solo apunte, reabierta: ese resultado sale ya puesto para corregirlo.
  const reopened = single ? match.entries[0] : undefined;
  const canNote =
    editable &&
    !(single && manual && match.entries.length > 0) &&
    // Con la partida ya decidida solo queda terminarla (o corregir un apunte de la lista).
    !(match.state.finished && !single);
  // Con algo escrito sin guardar, el formulario sigue siendo el mismo aunque otro cierre la partida o la reabra.
  const { pending, on } = useDrafts();
  const inputKey = useFormKey(pending.entry, entryKey(reopened));

  return (
    <div className="board-sheet">
      <header className="board-sheet-head">
        <p className="board-sheet-meta first-letter:uppercase">
          {formatDay(match.playedOn)} · partida {match.number}
          {match.tournamentRound ? ` · ronda ${match.tournamentRound} del torneo` : ''}
        </p>
        <p className="poker-note">{rulesSummary(match.sheet, match.rules)}</p>
      </header>

      {playing && <SheetScore match={match} names={names} label={label} />}

      {!playing && <SheetResult match={match} names={names} label={label} />}

      {editable && match.state.finished && !single && !manual && (
        <div className="board-banner panel-in" role="status">
          <span>{finishedText(match, label)}</span>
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

      {actions && (canNote || pending.entry) && (
        <EntryInput
          key={inputKey}
          match={match}
          label={label}
          actions={actions}
          editing={reopened}
          onInstantWin={setUndoWin}
          onDraft={on.entry}
          closed={!canNote}
        />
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

      {actions && ((editable && manual && match.entries.length > 0) || pending.points) && (
        <ManualPoints
          match={match}
          label={label}
          actions={actions}
          closed={!editable}
          onDraft={on.points}
        />
      )}

      {(pending.edit ||
        (match.entries.length > 0 &&
          !(
            single &&
            match.entries.length === 1 &&
            (playing ? !manual : match.sheet !== 'FINAL')
          ))) && (
        <EntryList
          match={match}
          label={label}
          actions={editable || pending.edit ? actions : undefined}
          closed={!editable}
          onDraft={on.edit}
          written={pending.edit}
        />
      )}

      {/* Terminada, lo siguiente es la revancha: los datos extra van detrás. */}
      {actions && !playing && <SheetButtons match={match} actions={actions} />}
      <FieldsPanel match={match} label={label} actions={actions} onDraft={on.fields} />
      {actions && playing && <SheetButtons match={match} actions={actions} />}
    </div>
  );
}
