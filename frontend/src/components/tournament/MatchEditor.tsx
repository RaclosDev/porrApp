import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  TournamentMatch,
  OrganizedTournament,
} from '../../services/endpoints/organizedTournaments';
import SelectMenu from '../SelectMenu';
import { undoToast } from '../../utils/undoToast';
import Field from '../Field';

export type TournamentUpdate = (
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  data?: object,
) => Promise<boolean>;

export default function MatchEditor({
  match,
  tournament,
  update,
  busy,
  close,
}: {
  match: TournamentMatch;
  tournament: OrganizedTournament;
  update: TournamentUpdate;
  busy: boolean;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const [homeScore, setHomeScore] = useState(match.homeScore?.toString() ?? '');
  const [awayScore, setAwayScore] = useState(match.awayScore?.toString() ?? '');
  const [outcome, setOutcome] = useState<string>(match.outcome ?? '');
  const date = match.scheduledAt ? new Date(match.scheduledAt) : null;
  const [scheduledAt, setScheduledAt] = useState(
    date
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      : '',
  );
  const [venue, setVenue] = useState(match.venue ?? '');
  const name = (id: string | null) =>
    tournament.participants.find((p) => p.id === id)?.name ?? 'Por decidir';
  const home = name(match.homeId),
    away = name(match.awayId);
  const ready = match.homeId && match.awayId && !match.bye;
  async function saveResult(event: FormEvent) {
    event.preventDefault();
    if (
      await update(`matches/${match.id}/result`, 'PUT', {
        homeScore: homeScore === '' ? null : Number(homeScore),
        awayScore: awayScore === '' ? null : Number(awayScore),
        outcome: outcome || null,
      })
    )
      close();
  }
  async function clearResult() {
    // Lo que había, para poder volver a guardarlo si se deshace.
    const previous = {
      homeScore: match.homeScore ?? null,
      awayScore: match.awayScore ?? null,
      outcome: match.outcome ?? null,
    };
    const saved = await update(`matches/${match.id}/result`, 'PUT', {
      homeScore: null,
      awayScore: null,
      outcome: null,
    });
    if (!saved) return;
    close();
    undoToast(
      `Resultado de ${home} — ${away} borrado`,
      async () => {
        if (!(await update(`matches/${match.id}/result`, 'PUT', previous))) {
          throw new Error('No se pudo recuperar el resultado');
        }
      },
      { undoneMessage: 'Resultado recuperado' },
    );
  }
  return (
    <div className="tournament-editor">
      <h3 ref={heading} tabIndex={-1}>
        {home} — {away}
      </h3>
      {ready && (
        <form onSubmit={(event) => void saveResult(event)}>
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
          <div className="tournament-actions">
            <button className="glass-btn primary-btn" disabled={busy}>
              Guardar resultado
            </button>
            {match.outcome && (
              <button
                className="glass-btn"
                type="button"
                disabled={busy}
                onClick={() => void clearResult()}
              >
                Borrar resultado
              </button>
            )}
          </div>
        </form>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void update(`matches/${match.id}`, 'PUT', {
            scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
            venue,
          }).then((saved) => {
            if (saved) close();
          });
        }}
      >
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
        <button className="glass-btn" disabled={busy}>
          Guardar horario
        </button>
      </form>
      <button className="glass-btn" onClick={close} disabled={busy}>
        Cerrar edición
      </button>
    </div>
  );
}
