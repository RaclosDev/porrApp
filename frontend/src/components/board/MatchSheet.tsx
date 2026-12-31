import {
  ArrowLeftRight,
  Eye,
  Maximize,
  Moon,
  RotateCcw,
  Scale,
  Trash2,
  Trophy,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import './boardExtras.css';
import type { BoardMatch, BoardSide } from '../../services/endpoints/board';
import { confirmAction } from '../../utils/confirmAction';
import { celebrate } from '../../utils/celebrate';
import { formatDay, isSingleShot, isSolo, sideName } from './boardFormat';
import MatchMenu from './MatchMenu';
import EntryInput from './sheet/EntryInput';
import EntryList from './sheet/EntryList';
import FieldsPanel from './sheet/FieldsPanel';
import MatchFelt from './sheet/MatchFelt';
import ManualPoints from './sheet/ManualPoints';
import SheetButtons from './sheet/SheetButtons';
import SheetResult from './sheet/SheetResult';
import SheetScore from './sheet/SheetScore';
import { entryKey, useDrafts, useFormKey } from './sheet/draft';
import PickWinner from './sheet/PickWinner';
import { hasBreakdown } from './sheet/entryValues';
import { finishedText } from './sheet/finishedText';
import { roundName } from './sheet/lateRound';
import type { RoundActions, SheetActions, SheetForm } from './sheet/sheetTypes';
import KeptDraft from './sheet/KeptDraft';
import { roundTexts, useUnsentRounds } from './sheet/unsentRounds';
import { tableTool } from './table/tableTools';

const TableMode = lazy(() => import('./table/TableMode'));

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  actions?: SheetActions;
  /** Si hay algo escrito sin guardar en la hoja. */
  onUnsaved?: (unsaved: boolean) => void;
  /** Con la partida acabada, a dónde seguir desde su cabecera. */
  link?: ReactNode;
  /** La hoja sigue montada detrás de otra vista: no pierde lo escrito. */
  hidden?: boolean;
}

/**
 * La hoja de una partida, para cualquiera de las siete formas de apuntar: marcador arriba con el líder
 * y lo que le falta a cada uno, cómo apuntar lo siguiente, los apuntes hechos (tocar uno lo corrige) y,
 * al acabar, quién ha ganado. Todos los cálculos vienen del servidor.
 */
export default function MatchSheet({
  match,
  names,
  actions: doing,
  onUnsaved,
  link,
  hidden,
}: Props) {
  const playing = match.status === 'PLAYING';
  const editable = !!doing && match.canEdit && playing;
  const label = (side: BoardSide) => sideName(side, (id) => names.get(id) ?? '?');
  const single = isSingleShot(match.sheet, match.rules);
  const unsent = useUnsentRounds(match, doing);
  // «Gana el juego» apunta de un toque: unos segundos para deshacerlo si fue sin querer.
  const [undoWin, setUndoWin] = useState<{ name: string; entries: number } | null>(null);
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
    // «Terminar» está abajo: sin esto, quien gana quedaría fuera de la vista.
    document.querySelector('.board-winner')?.scrollIntoView?.({ block: 'start' });
    if (isSolo(match)) return;
    if (match.sides.filter((side) => side.placement === 1).length !== 1) return;
    celebrate({
      key: `board-match-${match.id}`,
      from: document.querySelector('.board-winner .board-winner-faces'),
    });
  }, [playing, match]);
  // Jugar con el móvil en medio de la mesa: vidas, tanteo o libreta, según el juego.
  const [onTable, setOnTable] = useState(false);
  const tool = editable ? tableTool(match) : null;
  const manual = match.rules.leagueSystem === 'MANUAL' && !isSolo(match);
  // Una partida de un solo apunte, reabierta: ese resultado sale ya puesto para corregirlo.
  const reopened = single ? match.entries[0] : undefined;
  const canNote =
    editable &&
    !(single && manual && match.entries.length > 0) &&
    // Con la partida ya decidida solo queda terminarla (o corregir un apunte de la lista).
    !(match.state.finished && !single);
  // Con algo escrito sin guardar, el formulario sigue siendo el mismo aunque otro cierre la partida o la reabra.
  const { pending, on } = useDrafts(doing?.kept);
  const inputKey = useFormKey(pending.entry, entryKey(reopened));
  const unsaved = !!pending.entry || !!pending.edit || unsent.missing.length > 0;
  useEffect(() => onUnsaved?.(unsaved), [unsaved, onUnsaved]);
  // «Terminar sin ella»: al cerrarse la partida, lo escrito se va en vez de quedarse con su aviso.
  const [dropped, setDropped] = useState(false);
  if (dropped && !unsaved) setDropped(false);
  const keeps = { entry: pending.entry && !dropped, edit: pending.edit && !dropped };
  const forget = (...forms: SheetForm[]) => forms.forEach((form) => doing?.kept?.write(form, null));
  const leave = async (go: () => void) => {
    // Los datos extra se guardan solos al salir del campo, si aún se puede.
    const written = unsaved || pending.points || (pending.fields && !match.canEdit);
    const sure =
      !written ||
      (await confirmAction({
        title: 'Hay algo escrito sin guardar',
        message: 'Si sigues, se pierde.',
        confirmLabel: 'Seguir',
      }));
    if (!sure) return;
    if (written) {
      forget('entry', 'edit', 'points', 'fields');
      unsent.discard();
    }
    go();
  };
  const [picking, setPicking] = useState(false);
  const close = async (send: () => Promise<boolean> | void) => {
    if (unsaved) {
      const correcting = pending.edit || !!reopened;
      const sure = await confirmAction({
        title: correcting
          ? 'Hay una corrección sin guardar'
          : `Hay una ${roundName(match)} sin apuntar`,
        message: 'Si terminas ahora, no cuenta.',
        confirmLabel: 'Terminar sin ella',
      });
      if (!sure) return false;
      setDropped(true);
    }
    const ok = (await send()) !== false;
    if (!ok) setDropped(false);
    else if (unsaved) {
      forget('entry', 'edit');
      unsent.discard();
    }
    return ok;
  };
  const actions: RoundActions | undefined = doing && {
    ...doing,
    send: unsent.send,
    follow: unsent.follow,
    finish: (points) => close(() => doing.finish(points)),
    settle: (winner) => close(() => doing.settle(winner)),
    rematch: () => void leave(doing.rematch),
    newGame: () => void leave(doing.newGame),
  };

  // Se apunta en la mesa, bajo la cara de cada uno; ese formulario ya dice cómo va.
  const onFelt = canNote;
  const input = actions && (canNote || keeps.entry) && (
    <EntryInput
      key={inputKey}
      match={match}
      label={label}
      actions={actions}
      editing={reopened}
      onInstantWin={(name, entries) => setUndoWin({ name, entries })}
      onDraft={on.entry}
      closed={!canNote}
    />
  );

  const inCup = !!match.tournamentRound;
  // Los bandos secretos se saben al acabar: con el resultado ya puesto (reabierta), aún se cambian.
  // En un torneo, los emparejamientos los pone el torneo.
  const canRegroup =
    playing &&
    !inCup &&
    match.sides.length > 1 &&
    (match.entries.length === 0 || (match.rules.teams === 'FACTIONS' && single));
  // Un empate se deshace con un toque, y a veces se gana sin que lo diga el marcador (un objetivo secreto).
  const rivals = match.sides.length > 1 && match.sheet !== 'COOP' && !manual;
  const tied = rivals && !playing && match.canReopen && match.state.leaderSideIds.length > 1;
  const winnable = rivals && editable && !(single && match.sheet !== 'FINAL');
  const menu = actions && (
    <MatchMenu
      title={match.gameName}
      busy={actions.busy}
      actions={[
        playing &&
          !!match.watchToken && {
            label: 'Enlace para mirar',
            icon: <Eye size={20} aria-hidden="true" />,
            onSelect: () => void actions.watchLink(),
          },
        (tied || winnable) && {
          label: tied ? 'Desempatar' : 'Alguien gana ya',
          icon: tied ? (
            <Scale size={20} aria-hidden="true" />
          ) : (
            <Trophy size={20} aria-hidden="true" />
          ),
          onSelect: () => setPicking(true),
        },
        canRegroup &&
          !!actions.regroup && {
            label: match.rules.teams === 'FACTIONS' ? 'Cambiar bandos' : 'Cambiar equipos',
            icon: <ArrowLeftRight size={20} aria-hidden="true" />,
            onSelect: actions.regroup,
          },
        !playing &&
          match.canReopen && {
            label: 'Reabrir',
            icon: <RotateCcw size={20} aria-hidden="true" />,
            onSelect: actions.reopen,
          },
        !playing &&
          !!actions.endNight && {
            label: 'Terminar la noche',
            icon: <Moon size={20} aria-hidden="true" />,
            onSelect: actions.endNight,
          },
        match.canDelete &&
          !inCup && {
            label: playing ? 'Quitar partida' : 'Borrar partida',
            icon: <Trash2 size={20} aria-hidden="true" />,
            onSelect: actions.deleteMatch,
            danger: true,
          },
      ]}
    />
  );

  const pick = actions && picking && (tied || winnable) && (
    <PickWinner
      match={match}
      label={label}
      actions={actions}
      title={tied ? '¿Quién gana el desempate?' : '¿Quién gana?'}
      among={tied ? match.state.leaderSideIds : match.sides.map((side) => side.id)}
      onDone={() => setPicking(false)}
    />
  );

  return (
    <div className={`board-sheet${playing ? '' : ' is-done'}`} hidden={hidden}>
      {playing && (
        <MatchFelt match={match} menu={menu}>
          {pick}
          {tool && onFelt && !pick && (
            <button type="button" className="board-tool" onClick={() => setOnTable(true)}>
              <Maximize size={18} aria-hidden="true" />
              Pantalla completa
            </button>
          )}
          {onFelt && !pick && input}
          {!onFelt && <SheetScore match={match} names={names} label={label} />}
        </MatchFelt>
      )}
      <section className="paper-panel album-sheet poker-panel board-sheet-panel">
        {!playing && (
          <>
            <header className="home-list-header">
              <h2>{match.gameName}</h2>
              {link}
              {menu}
            </header>
            <p className="poker-note board-match-when">
              Partida {match.number}
              {match.playedOn && ` · ${formatDay(match.playedOn)}`}
              {match.tournamentRound ? ` · ronda ${match.tournamentRound}` : ''}
            </p>
            <SheetResult match={match} names={names} label={label} />
            {pick}
            {/* Unas tablas son un resultado; un empate a puntos casi siempre se desempata. */}
            {actions && tied && !pick && match.sheet !== 'VERSUS' && match.sheet !== 'WINNER' && (
              <button
                type="button"
                className="glass-btn board-untie"
                onClick={() => setPicking(true)}
              >
                <Scale size={18} aria-hidden="true" /> Desempatar
              </button>
            )}
            {actions && <SheetButtons match={match} actions={actions} />}
          </>
        )}

        {actions && editable && match.state.finished && !single && !manual && (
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

        {!onFelt && input}

        {actions && unsent.missing.length > 0 && (
          <KeptDraft
            text={roundTexts(match, label, unsent.missing).map(
              (text) => `${canNote ? 'Falta la' : 'Ya decidida, sin la'} ${text}`,
            )}
            onRetry={canNote ? unsent.retry : undefined}
            disabled={actions.busy}
            clearLabel="Descartar"
            onClear={unsent.discard}
          />
        )}

        {/* Solo mientras sea la última mano: si otro apunta detrás, se borraría la suya. */}
        {actions && editable && undoWin && match.entries.length === undoWin.entries && (
          <p className="board-undo panel-in" role="status">
            <span>
              Juego para <strong>{undoWin.name}</strong>.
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

        {(keeps.edit ||
          (match.entries.length > 0 &&
            !(
              single &&
              match.entries.length === 1 &&
              (playing ? !manual : !hasBreakdown(match))
            ))) && (
          <EntryList
            match={match}
            label={label}
            actions={editable || keeps.edit ? actions : undefined}
            closed={!editable}
            onDraft={on.edit}
            written={pending.edit}
          />
        )}

        <FieldsPanel match={match} label={label} actions={actions} onDraft={on.fields} />
        {actions && playing && <SheetButtons match={match} actions={actions} />}
      </section>
      {onTable && tool && actions && (
        <Suspense fallback={null}>
          <TableMode
            tool={tool}
            match={match}
            label={label}
            actions={actions}
            onClose={() => setOnTable(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
