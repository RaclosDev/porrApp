import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import CreateSimpleLeague from '../components/createLeague/CreateSimpleLeague';
import { createBoardLeague } from '../services/endpoints/board';
import { queryKeys } from '../services/queryKeys';
import { scoreboardPath } from '../utils/scoreboardLeague';

export default function CreateTracker() {
  const queryClient = useQueryClient();
  // La misma clave en cada reintento: el servidor no crea la liga dos veces.
  const [creationKey] = useState(() => crypto.randomUUID());

  return (
    <CreateSimpleLeague
      title="Marcadores de juegos"
      intro="Un grupo para llevar la cuenta de todos los juegos a los que juguéis."
      field={{
        id: 'tracker-name',
        label: 'Nombre',
        placeholder: 'Por ejemplo: Gym o Los del viernes',
      }}
      submitLabel="Crear marcador"
      back={{ to: '/mis-ligas', label: 'Cancelar' }}
      errors={{ empty: 'Ponle nombre al marcador.', failed: 'No se pudo crear el marcador' }}
      create={async (name) => {
        const tracker = await createBoardLeague(name, creationKey);
        // La liga nueva tiene que estar en «Mis ligas» antes de abrirla como activa.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.trackers() }),
          queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() }),
        ]);
        return scoreboardPath(tracker.id);
      }}
    >
      <p className="create-league-hint">
        Cada día eliges quién ha venido y a qué jugáis. Puedes usar juegos preparados o añadir
        cualquiera con su nombre y sus reglas de puntuación. Las partidas se guardan por día y suman
        al ranking general y al de cada juego.
      </p>

      <p className="create-league-hint">
        Desde el grupo puedes compartir un QR o un enlace para invitar a tus amigos; cada uno
        aparecerá como jugador al entrar.
      </p>
    </CreateSimpleLeague>
  );
}
