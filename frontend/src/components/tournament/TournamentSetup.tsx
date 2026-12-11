import { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import type { OrganizedTournament } from '../../services/endpoints/organizedTournaments';
import type { TournamentUpdate } from './MatchEditor';
import { confirmAction } from '../../utils/confirmAction';
import SelectMenu from '../SelectMenu';
import { useFlip } from '../../hooks/useFlip';
import { useDragReorder } from '../../hooks/useDragReorder';
import { undoToast } from '../../utils/undoToast';

export default function TournamentSetup({
  tournament: t,
  update,
  busy,
  readLatest,
}: {
  tournament: OrganizedTournament;
  update: TournamentUpdate;
  busy: boolean;
  /** Lee el torneo recién guardado; sirve para colocar de nuevo a quien se acaba de quitar. */
  readLatest?: () => OrganizedTournament | undefined;
}) {
  const [name, setName] = useState('');
  // Orden local (O1): al subir, bajar o arrastrar, la lista se recoloca al momento y el servidor
  // se entera después; si falla, se vuelve al orden del servidor.
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const orderRef = useRef<string[] | null>(null);
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const participants = (() => {
    if (!localOrder || localOrder.length !== t.participants.length) return t.participants;
    const byId = new Map(t.participants.map((p) => [p.id, p]));
    const sorted = localOrder.flatMap((id) => byId.get(id) ?? []);
    return sorted.length === t.participants.length ? sorted : t.participants;
  })();
  // Al subir o bajar un participante, las filas se deslizan a su sitio en vez de saltar.
  const participantsRef = useFlip<HTMLOListElement>(participants.map((p) => p.id).join('|'));
  const [format, setFormat] = useState('LEAGUE');
  const [draw, setDraw] = useState('RANDOM');
  const [legs, setLegs] = useState(1);
  const [win, setWin] = useState(3);
  const [drawPoints, setDrawPoints] = useState(1);
  const [loss, setLoss] = useState(0);
  const [homeId, setHomeId] = useState('');
  const [awayId, setAwayId] = useState('');
  const [round, setRound] = useState(1);
  const [firstId, setFirstId] = useState('');
  const [secondId, setSecondId] = useState('');
  const scheduled = t.matches.length > 0;
  const played = t.matches.some((m) => m.outcome && !m.bye);
  async function commitOrder() {
    const ids = orderRef.current;
    if (!ids) return;
    if (inFlight.current) {
      // Ya hay un guardado en curso: el siguiente espera a que el torneo se actualice.
      timer.current = window.setTimeout(() => void commitOrder(), 350);
      return;
    }
    inFlight.current = true;
    await update('order', 'PUT', { participantIds: ids });
    inFlight.current = false;
    if (orderRef.current !== ids) {
      // Se movió algo mientras se guardaba: se envía el orden nuevo.
      timer.current = window.setTimeout(() => void commitOrder(), 350);
      return;
    }
    // Guardado, o fallido y entonces se vuelve al orden del servidor: en ambos casos manda él.
    orderRef.current = null;
    setLocalOrder(null);
  }
  function reorder(from: number, to: number, delay: number) {
    const ids = participants.map((p) => p.id);
    if (to < 0 || to >= ids.length || from === to) return;
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved as string);
    orderRef.current = ids;
    setLocalOrder(ids);
    window.clearTimeout(timer.current);
    if (delay === 0) void commitOrder();
    else timer.current = window.setTimeout(() => void commitOrder(), delay);
  }
  // Arrastrar desde el asa (T11): atajo de los botones ↑/↓, que se quedan.
  const dragProps = useDragReorder((from, to) => reorder(from, to, 450));
  async function remove(index: number) {
    const removed = participants[index];
    if (!removed) return;
    const saved = await update(`participants/${removed.id}?revision=${t.revision}`, 'DELETE');
    if (!saved) return;
    undoToast(
      `Se ha quitado a ${removed.name}`,
      async () => {
        // La API solo añade al final: se vuelve a añadir y se coloca en su sitio.
        if (!(await update('participants', 'POST', { name: removed.name }))) {
          throw new Error('No se pudo volver a añadir al participante');
        }
        const latest = readLatest?.()?.participants;
        const added = latest?.at(-1);
        if (!latest || !added || index >= latest.length - 1) return;
        const ids = latest.map((p) => p.id);
        ids.pop();
        ids.splice(index, 0, added.id);
        await update('order', 'PUT', { participantIds: ids });
      },
      { undoneMessage: `${removed.name} vuelve a estar en la lista` },
    );
  }
  return (
    <>
      <section
        className="paper-panel album-sheet tournament-section"
        aria-labelledby="participants-title"
      >
        <h2 id="participants-title">
          Participantes <span className="text-muted">({t.participants.length}/64)</span>
        </h2>
        {!scheduled && (
          <form
            className="tournament-inline"
            onSubmit={(event) => {
              event.preventDefault();
              void update('participants', 'POST', { name: name.trim() }).then((saved) => {
                if (saved) setName('');
              });
            }}
          >
            <label>
              Nombre del participante
              <input
                className="glass-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={80}
              />
            </label>
            <button className="glass-btn" disabled={busy || t.participants.length >= 64}>
              Añadir
            </button>
          </form>
        )}
        {!t.participants.length && (
          <p>Añade personas, equipos o parejas. Solo necesitas sus nombres.</p>
        )}
        <ol ref={participantsRef} className="tournament-participants">
          {participants.map((p, i) => (
            <li key={p.id} data-flip-key={p.id}>
              <form
                className="tournament-inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  void update(`participants/${p.id}`, 'PUT', {
                    name: String(fields.get('name')).trim(),
                  });
                }}
              >
                <label className="sr-only" htmlFor={`participant-${p.id}`}>
                  Nombre de {p.name}
                </label>
                <input
                  className="glass-input"
                  id={`participant-${p.id}`}
                  name="name"
                  defaultValue={p.name}
                  required
                  maxLength={80}
                />
                <button
                  className="glass-btn"
                  disabled={busy}
                  aria-label={`Guardar nombre de ${p.name}`}
                >
                  Guardar
                </button>
              </form>
              {!scheduled && (
                <div className="tournament-actions">
                  <span className="drag-handle" aria-hidden="true" {...dragProps(i)}>
                    <GripVertical size={18} />
                  </span>
                  <button
                    className="glass-btn"
                    disabled={i === 0}
                    aria-label={`Subir a ${p.name}`}
                    onClick={() => reorder(i, i - 1, 0)}
                  >
                    ↑
                  </button>
                  <button
                    className="glass-btn"
                    disabled={i === participants.length - 1}
                    aria-label={`Bajar a ${p.name}`}
                    onClick={() => reorder(i, i + 1, 0)}
                  >
                    ↓
                  </button>
                  <button
                    className="glass-btn"
                    disabled={busy}
                    aria-label={`Quitar a ${p.name}`}
                    onClick={() => void remove(i)}
                  >
                    Quitar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
        {scheduled && (
          <p>
            Para añadir o quitar participantes, borra primero el calendario. Los nombres se pueden
            corregir en cualquier momento.
          </p>
        )}
      </section>
      <section
        className="paper-panel album-sheet tournament-section"
        aria-labelledby="schedule-title"
      >
        <h2 id="schedule-title">Preparar encuentros</h2>
        {scheduled ? (
          <>
            {t.format === 'KNOCKOUT' && !played && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void update('positions', 'PUT', { firstId, secondId });
                }}
              >
                <h3>Recolocar el cuadro</h3>
                <p>
                  Intercambia dos participantes conservando los horarios. Disponible hasta que se
                  guarde el primer resultado.
                </p>
                <div className="tournament-fields">
                  <label>
                    Mover participante
                    <SelectMenu
                      className="glass-input"
                      label="Mover participante"
                      required
                      value={firstId}
                      onChange={setFirstId}
                      items={[
                        { value: '', label: 'Seleccionar' },
                        ...t.participants.map((p) => ({ value: p.id, label: p.name })),
                      ]}
                    />
                  </label>
                  <label>
                    Intercambiar con
                    <SelectMenu
                      className="glass-input"
                      label="Intercambiar con"
                      required
                      value={secondId}
                      onChange={setSecondId}
                      items={[
                        { value: '', label: 'Seleccionar' },
                        ...t.participants
                          .filter((p) => p.id !== firstId)
                          .map((p) => ({ value: p.id, label: p.name })),
                      ]}
                    />
                  </label>
                </div>
                <button
                  className="glass-btn"
                  disabled={busy || !firstId || !secondId || firstId === secondId}
                >
                  Intercambiar posiciones
                </button>
              </form>
            )}
            <p>
              {played
                ? 'Ya hay resultados guardados. Puedes corregirlos desde cada encuentro.'
                : 'Puedes rehacer el calendario o cambiar el orden de los participantes mientras no haya resultados.'}
            </p>
            {!played && (
              <button
                className="glass-btn"
                disabled={busy}
                onClick={() =>
                  void confirmAction({
                    title: 'Rehacer calendario',
                    message:
                      'Se borrarán los cruces y horarios actuales. Los participantes se conservarán.',
                    confirmLabel: 'Borrar calendario',
                  }).then((confirmed) => {
                    if (confirmed) void update(`schedule?revision=${t.revision}`, 'DELETE');
                  })
                }
              >
                Borrar calendario y recolocar
              </button>
            )}
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void update('schedule', 'POST', {
                format,
                draw,
                legs,
                winPoints: win,
                drawPoints,
                lossPoints: loss,
              });
            }}
          >
            <div className="tournament-fields">
              <label>
                Formato
                <SelectMenu
                  className="glass-input"
                  label="Formato"
                  value={format}
                  onChange={setFormat}
                  items={[
                    { value: 'LEAGUE', label: 'Liga: todos contra todos' },
                    { value: 'KNOCKOUT', label: 'Eliminatoria' },
                  ]}
                />
              </label>
              {format === 'LEAGUE' ? (
                <label>
                  Vueltas
                  <SelectMenu
                    className="glass-input"
                    label="Vueltas"
                    value={String(legs)}
                    onChange={(next) => setLegs(Number(next))}
                    items={[
                      { value: '1', label: 'Una vuelta' },
                      { value: '2', label: 'Ida y vuelta' },
                    ]}
                  />
                </label>
              ) : (
                <label>
                  Crear cuadro
                  <SelectMenu
                    className="glass-input"
                    label="Crear cuadro"
                    value={draw}
                    onChange={setDraw}
                    items={[
                      { value: 'RANDOM', label: 'Sorteo aleatorio' },
                      { value: 'SEEDED', label: 'Cabezas de serie según la lista' },
                      { value: 'MANUAL', label: 'Orden manual: 1 contra 2, 3 contra 4…' },
                    ]}
                  />
                </label>
              )}
            </div>
            {format === 'LEAGUE' ? (
              <fieldset>
                <legend>Puntos de la clasificación</legend>
                <div className="tournament-fields">
                  <label>
                    Victoria
                    <input
                      className="glass-input"
                      type="number"
                      min={0}
                      max={100}
                      required
                      value={win}
                      onChange={(event) => setWin(Number(event.target.value))}
                    />
                  </label>
                  <label>
                    Empate
                    <input
                      className="glass-input"
                      type="number"
                      min={0}
                      max={100}
                      required
                      value={drawPoints}
                      onChange={(event) => setDrawPoints(Number(event.target.value))}
                    />
                  </label>
                  <label>
                    Derrota
                    <input
                      className="glass-input"
                      type="number"
                      min={0}
                      max={100}
                      required
                      value={loss}
                      onChange={(event) => setLoss(Number(event.target.value))}
                    />
                  </label>
                </div>
              </fieldset>
            ) : (
              <p>
                Los pases libres se resuelven automáticamente. Reordena la lista antes de generar el
                cuadro para fijar los cruces o las cabezas de serie.
              </p>
            )}
            <button className="glass-btn primary-btn" disabled={busy || t.participants.length < 2}>
              Generar {format === 'LEAGUE' ? 'liga' : 'cuadro'}
            </button>
          </form>
        )}
        {t.format === 'MANUAL' && t.participants.length >= 2 && (
          <details>
            <summary>Añadir encuentros a mano</summary>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void update('matches', 'POST', {
                  homeId,
                  awayId,
                  round,
                  scheduledAt: null,
                  venue: null,
                });
              }}
            >
              <p>Usa esta opción si ya tienes un calendario preparado.</p>
              <div className="tournament-fields">
                <label>
                  Primer participante
                  <SelectMenu
                    className="glass-input"
                    label="Primer participante"
                    required
                    value={homeId}
                    onChange={setHomeId}
                    items={[
                      { value: '', label: 'Seleccionar' },
                      ...t.participants.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                </label>
                <label>
                  Segundo participante
                  <SelectMenu
                    className="glass-input"
                    label="Segundo participante"
                    required
                    value={awayId}
                    onChange={setAwayId}
                    items={[
                      { value: '', label: 'Seleccionar' },
                      ...t.participants
                        .filter((p) => p.id !== homeId)
                        .map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                </label>
                <label>
                  Jornada o ronda
                  <input
                    className="glass-input"
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={round}
                    onChange={(event) => setRound(Number(event.target.value))}
                  />
                </label>
              </div>
              <button className="glass-btn" disabled={busy}>
                Añadir encuentro
              </button>
            </form>
          </details>
        )}
      </section>
    </>
  );
}
