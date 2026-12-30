import type { BoardLeague } from '../../services/endpoints/board';
import PeopleListDialog from '../PeopleListDialog';
import { RosterAvatar, RosterName } from '../RosterFaces';

/** Quién juega en la liga, con o sin cuenta, y cuántas partidas lleva: la hoja de cualquier otra liga. */
export default function BoardPlayersDialog({
  league,
  onClose,
}: {
  league: BoardLeague;
  onClose: () => void;
}) {
  return (
    <PeopleListDialog
      title="Jugadores"
      subtitle={league.name}
      people={league.players.map((player) => ({
        key: player.id,
        name: player.name,
        avatarUrl: null,
        avatar: <RosterAvatar playerId={player.id} name={player.name} size={36} zoomable />,
        label: <RosterName playerId={player.id} name={player.name} />,
        badge: player.linked ? undefined : 'Invitado',
        value: `${player.matches} ${player.matches === 1 ? 'partida' : 'partidas'}`,
      }))}
      onClose={onClose}
    />
  );
}
