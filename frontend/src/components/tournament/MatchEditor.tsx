import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  TournamentMatch,
  OrganizedTournament,
} from '../../services/endpoints/organizedTournaments';
import SelectMenu from '../SelectMenu';
import { undoToast } from '../../utils/undoToast';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useUnsavedChanges } from '../../utils/unsavedChanges';
import Field from '../Field';

export type TournamentUpdate = (
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  data?: object,
  /** El encuentro tal como se veía: si otro organizador lo ha cambiado, no se pisa. */
  seenMatch?: TournamentMatch,
) => Promise<boolean>;

const scoreText = (score: number | null) => score?.toString() ?? '';

/** Quién gana según el marcador; null si falta. */
const byScore = (home: number | null, away: number | null) =>
  home === null || away === null ? null : home > away ? 'HOME' : home < away ? 'AWAY' : 'DRAW';

/** La fecha como la escribe el campo: en hora local. */
function localDate(iso: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function MatchEditor({
  match,
  tournament,
  update,
  busy,
  close,
  leave,
  feedback,
}: {
  match: TournamentMatch;
  tournament: OrganizedTournament;
  update: TournamentUpdate;
  busy: boolean;
  close: () => void;
  /** Cierra sin guardar: con algo escrito, pregunta antes. */
  leave: () => void;
  /** Por qué no se ha guardado: junto a los botones, que es donde se mira. */
  feedback?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  // Lo guardado al abrir o en el último cambio, para saber qué se ha tocado aquí.
  const [saved, setSaved] = useState(match);
  const [homeScore, setHomeScore] = useState(scoreText(match.homeScore));
  const [awayScore, setAwayScore] = useState(scoreText(match.awayScore));
  const [outcome, setOutcome] = useState<string>(match.outcome ?? '');
  const [scheduledAt, setScheduledAt] = useState(localDate(match.scheduledAt));
  const [venue, setVenue] = useState(match.venue ?? '');
  const result = {
    homeScore: homeScore === '' ? null : Number(homeScore),
    awayScore: awayScore === '' ? null : Number(awayScore),
    outcome: outcome || null,
  };
  const resultChanged =
    result.homeScore !== saved.homeScore ||
    result.awayScore !== saved.awayScore ||
    (result.outcome ?? byScore(result.homeScore, result.awayScore)) !== saved.outcome;
  const dateChanged = scheduledAt !== localDate(saved.scheduledAt);
  const venueChanged = venue.trim() !== (saved.venue ?? '');
  useUnsavedChanges(
    resultChanged || dateChanged || venueChanged,
    'El encuentro tiene cambios sin guardar.',
  );
  // Guardando no se cierra: «Atrás» espera a que acabe.
  useBackToClose(() => {
    if (!busy) leave();
  });
  const showResult = (next: Pick<TournamentMatch, 'homeScore' | 'awayScore' | 'outcome'>) => {
    setHomeScore(scoreText(next.homeScore));
    setAwayScore(scoreText(next.awayScore));
    setOutcome(next.outcome ?? '');
  };
  // Cambió por fuera (un «Deshacer»): se enseña, salvo en lo que se está escribiendo.
  if (match !== saved) {
    setSaved(match);
    if (!resultChanged) showResult(match);
    if (!dateChanged) setScheduledAt(localDate(match.scheduledAt));
    if (!venueChanged) setVenue(match.venue ?? '');
  }
  const name = (id: string | null) =>
    tournament.participants.find((p) => p.id === id)?.name ?? 'Por decidir';
  const home = name(match.homeId),
    away = name(match.awayId);
  const ready = match.homeId && match.awayId && !match.bye;
  const saveDetails = async () =>
    !(dateChanged || venueChanged) ||
    update(
      `matches/${match.id}`,
      'PUT',
      { scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null, venue },
      match,
    );
  /** Solo lo que ha cambiado. El resultado va antes: es lo que se puede rechazar y así no queda nada a medias. */
  async function save(event: FormEvent) {
    event.preventDefault();
    if (resultChanged && !(await update(`matches/${match.id}/result`, 'PUT', result, match)))
      return;
    if (await saveDetails()) close();
  }
  async function clearResult() {
    // Lo que había, para poder volver a guardarlo si se deshace.
    const previous = {
      homeScore: match.homeScore ?? null,
      awayScore: match.awayScore ?? null,
      outcome: match.outcome ?? null,
    };
    const none = { homeScore: null, awayScore: null, outcome: null };
    if (!(await update(`matches/${match.id}/result`, 'PUT', none, match))) return;
    showResult(none);
    undoToast(
      `Resultado de ${home} — ${away} borrado`,
      async () => {
        // Si mientras tanto alguien ha puesto otro, se queda el suyo.
        const seen = { ...match, ...none };
        if (!(await update(`matches/${match.id}/result`, 'PUT', previous, seen))) {
          throw new Error('No se pudo recuperar el resultado');
        }
      },
      { undoneMessage: 'Resultado recuperado' },
    );
    if (await saveDetails()) close();
  }
  return (
    <form className="tournament-editor" onSubmit={(event) => void save(event)}>
      <h3 ref={heading} tabIndex={-1}>
        {home} — {away}
      </h3>
      {ready && (
        <>
          <div className="tournament-fields">
            <Field label={<>Marcador de {home}</>}>
              <input
                className="glass-input"
                type="number"
                min={0}
                max={1000000}
                value={homeScore}
                onChange={(event) => {
                  setHomeScore(event.target.value);
                  setOutcome('');
                }}
              />
            </Field>
            <Field label={<>Marcador de {away}</>}>
              <input
                className="glass-input"
                type="number"
                min={0}
                max={1000000}
                value={awayScore}
                onChange={(event) => {
                  setAwayScore(event.target.value);
                  setOutcome('');
                }}
              />
            </Field>
          </div>
          <Field label="Resultado">
            <SelectMenu
              className="glass-input"
              label="Resultado"
              value={outcome}
              onChange={setOutcome}
              items={[
                { value: '', label: 'Según el marcador' },
                { value: 'HOME', label: `Gana ${home}` },
                { value: 'AWAY', label: `Gana ${away}` },
                ...(tournament.format !== 'KNOCKOUT' ? [{ value: 'DRAW', label: 'Empate' }] : []),
              ]}
            />
          </Field>
          <p className="text-muted">
            Puedes dejar los marcadores vacíos y elegir el ganador. Si hay empate en una
            eliminatoria, indica quién ganó el desempate.
          </p>
        </>
      )}
      <div className="tournament-fields">
        <Field label="Fecha y hora local">
          <input
            className="glass-input"
            type="datetime-local"
            value={scheduledAt}
            onChange={(event) => setScheduledAt(event.target.value)}
          />
        </Field>
        <Field label="Lugar o mesa">
          <input
            className="glass-input"
            value={venue}
            maxLength={120}
            onChange={(event) => setVenue(event.target.value)}
          />
        </Field>
      </div>
      {feedback}
      <div className="tournament-actions">
        <button className="glass-btn primary-btn" disabled={busy}>
          Guardar
        </button>
        {ready && match.outcome && (
          <button
            className="glass-btn"
            type="button"
            disabled={busy}
            onClick={() => void clearResult()}
          >
            Borrar resultado
          </button>
        )}
        <button className="glass-btn" type="button" onClick={leave} disabled={busy}>
          Cerrar edición
        </button>
      </div>
    </form>
  );
}
