import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createOrganizedTournament } from '../services/endpoints/organizedTournaments';
import { queryKeys } from '../services/queryKeys';
import { errorMessage } from '../utils/errors';
import SelectMenu from '../components/SelectMenu';
import '../styles/organized-tournament.css';
import { LEAGUE_NAME_MAX } from '../utils/constants';
import Field, { FormError } from '../components/Field';

export default function CreateTournament() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [creationKey] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [activity, setActivity] = useState('');
  const [participantType, setParticipantType] = useState('INDIVIDUAL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const tournament = await createOrganizedTournament({
        name: name.trim(),
        activity: activity.trim(),
        participantType,
        creationKey,
      });
      await client.invalidateQueries({ queryKey: queryKeys.myGroups() });
      navigate(`/torneos/${tournament.id}`, { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, 'No se pudo crear el torneo.'));
      setBusy(false);
    }
  }
  return (
    <section className="view-section active tournament-page">
      <Link to="/mis-ligas">← Mis ligas</Link>
      <header>
        <h1 className="poster-title">Organizar un torneo</h1>
        <p>
          Añade participantes, prepara los encuentros y publica los resultados. Tú lo administras y
          cualquiera puede seguirlo con un enlace.
        </p>
      </header>
      <form
        className="paper-panel album-sheet tournament-section"
        onSubmit={(event) => void submit(event)}
      >
        <Field label="Nombre del torneo">
          <input
            className="glass-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={LEAGUE_NAME_MAX}
            autoComplete="off"
          />
        </Field>
        <Field label="Deporte o juego">
          <input
            className="glass-input"
            value={activity}
            onChange={(event) => setActivity(event.target.value)}
            required
            maxLength={80}
            placeholder="Por ejemplo, fútbol, petanca o Pokémon TCG"
          />
        </Field>
        <Field label="Participan">
          <SelectMenu
            className="glass-input"
            label="Participan"
            value={participantType}
            onChange={setParticipantType}
            items={[
              { value: 'INDIVIDUAL', label: 'Personas' },
              { value: 'TEAM', label: 'Equipos' },
              { value: 'PAIR', label: 'Parejas' },
            ]}
          />
        </Field>
        <p>
          Puedes invitar a gente desde Mis ligas. Si publicas el torneo, cualquiera con el enlace
          podrá consultarlo.
        </p>
        {error && <FormError>{error}</FormError>}
        <button className="glass-btn primary-btn" disabled={busy}>
          {busy ? 'Creando…' : 'Crear torneo'}
        </button>
      </form>
    </section>
  );
}
