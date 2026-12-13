import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import CreateSimpleLeague from '../components/createLeague/CreateSimpleLeague';
import { createPokerLeague } from '../services/endpoints/poker';
import { queryKeys } from '../services/queryKeys';

export default function CreatePokerLeague() {
  const client = useQueryClient();
  // La misma clave en cada reintento: el servidor no crea la liga dos veces.
  const [creationKey] = useState(() => crypto.randomUUID());

  return (
    <CreateSimpleLeague
      title="Crear liga de póker"
      intro="Reúne al grupo y organiza vuestros torneos de Texas Hold’em."
      field={{
        id: 'poker-league-name',
        label: 'Nombre de la liga',
        placeholder: 'Por ejemplo, Póker de los sábados',
      }}
      submitLabel="Crear liga"
      back={{ to: '/crear-liga', label: 'Volver' }}
      errors={{ empty: 'Ponle nombre a la liga.', failed: 'No se pudo crear la liga de póker.' }}
      create={async (name) => {
        const league = await createPokerLeague(name, creationKey);
        await client.invalidateQueries({ queryKey: queryKeys.myGroups() });
        return `/?group=${league.id}`;
      }}
    />
  );
}
