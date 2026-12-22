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
      title="Crear liga de juegos"
      field={{
        id: 'tracker-name',
        label: 'Nombre de la liga',
        placeholder: 'Los del viernes',
      }}
      submitLabel="Crear liga"
      back={{ to: '/crear-liga', label: 'Volver' }}
      errors={{ empty: 'Ponle nombre a la liga.', failed: 'No se pudo crear la liga' }}
      create={async (name) => {
        const tracker = await createBoardLeague(name, creationKey);
        // La liga nueva tiene que estar en «Mis ligas» antes de abrirla como activa.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.trackers() }),
          queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() }),
        ]);
        return scoreboardPath(tracker.id);
      }}
    />
  );
}
