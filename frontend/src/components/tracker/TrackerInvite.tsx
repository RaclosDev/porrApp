import type { BoardLeague } from '../../services/endpoints/board';
import { joinLink } from '../../utils/leagueInvite';
import InvitePanel from '../league/InvitePanel';

interface Props {
  tracker: Pick<BoardLeague, 'name' | 'joinCode'>;
}

/** Cómo entra la gente a la liga: escaneando el QR, con el código o con el enlace. */
export default function TrackerInvite({ tracker }: Props) {
  return (
    <section
      id="tracker-invite"
      className="paper-panel album-sheet tracker-section tracker-invite"
      aria-labelledby="tracker-invite-title"
    >
      <h2 id="tracker-invite-title" className="tracker-heading">
        Invitar a la liga
      </h2>
      <InvitePanel name={tracker.name} link={joinLink(tracker.joinCode)} code={tracker.joinCode} />
    </section>
  );
}
