import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  mergeBoardPlayer,
  renameBoardPlayer,
  type BoardLeague,
} from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import { confirmAction } from '../../utils/confirmAction';
import { errorMessage } from '../../utils/errors';
import SelectMenu from '../SelectMenu';

/**
 * Un jugador sin cuenta: corregir su nombre o juntarlo con otro. Quien tiene cuenta no sale aquí: su
 * nombre es el de su perfil.
 */
export default function BoardGuestEditor({
  league,
  guest,
  onDone,
}: {
  league: BoardLeague;
  guest: { id: number; name: string };
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(guest.name);
  const [into, setInto] = useState('');
  const save = useMutation({
    mutationFn: (action: () => Promise<BoardLeague>) => action(),
    onSuccess: (next) => {
      client.setQueryData(queryKeys.tracker(league.id), next);
      // El historial y el ranking llevan los nombres: se piden al volver a ellos.
      void client.invalidateQueries({ queryKey: queryKeys.tracker(league.id) });
      onDone();
    },
    onError: (error) => toast.error(errorMessage(error, 'No se pudo guardar')),
  });
  const others = league.players.filter((player) => player.id !== guest.id);

  const merge = async () => {
    const other = others.find((player) => String(player.id) === into);
    if (!other) return;
    const confirmed = await confirmAction({
      title: `¿Juntar a ${guest.name} con ${other.name}?`,
      message: `Las partidas de ${guest.name} pasan a ${other.name}. No se puede deshacer.`,
      confirmLabel: 'Juntar',
    });
    if (confirmed) save.mutate(() => mergeBoardPlayer(league.id, guest.id, other.id));
  };

  return (
    <div className="board-guest-editor panel-in">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(() => renameBoardPlayer(league.id, guest.id, name.trim()));
        }}
      >
        <input
          className="glass-input"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          aria-label={`Nuevo nombre de ${guest.name}`}
        />
        <button
          type="submit"
          className="league-admin-mini-btn"
          disabled={save.isPending || !name.trim() || name.trim() === guest.name}
        >
          Guardar
        </button>
      </form>
      {others.length > 0 && (
        <div>
          <SelectMenu
            className="glass-input"
            label="Juntar con"
            placeholder="Juntar con…"
            value={into}
            onChange={setInto}
            items={others.map((player) => ({ value: String(player.id), label: player.name }))}
          />
          <button
            type="button"
            className="league-admin-mini-btn"
            disabled={save.isPending || into === ''}
            onClick={() => void merge()}
          >
            Juntar
          </button>
        </div>
      )}
    </div>
  );
}
