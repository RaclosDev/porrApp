import LeagueInviteDialog from '../league/LeagueInviteDialog';
import { joinLink } from '../../utils/leagueInvite';
import { upcomingTournamentWhen } from './pokerFormat';

interface Props {
  league: { name: string; joinCode: string };
  /** Con torneo, el enlace además apunta a quien lo abre a ese torneo. */
  tournament?: { id: number; date: string; time?: string | null };
  onClose: () => void;
}

/**
 * Invitar a la liga o a un torneo con la hoja común. El enlace de un torneo une a la liga si hace
 * falta y apunta al torneo.
 */
export default function PokerInviteDialog({ league, tournament, onClose }: Props) {
  if (!tournament) {
    return <LeagueInviteDialog name={league.name} joinCode={league.joinCode} onClose={onClose} />;
  }
  const when = upcomingTournamentWhen(tournament);
  return (
    <LeagueInviteDialog
      name={league.name}
      joinCode={league.joinCode}
      title="Invitar al torneo"
      link={joinLink(league.joinCode, tournament.id)}
      message={`Torneo de póker de ${league.name}, ${when}. Apúntate aquí:`}
      qrLabel={`Código QR para apuntarse al torneo de ${league.name}`}
      note={`Torneo del ${when}. Quien abra el enlace entra en la liga y queda apuntado.`}
      onClose={onClose}
    />
  );
}
