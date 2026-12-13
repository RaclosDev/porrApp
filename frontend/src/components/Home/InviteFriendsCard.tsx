import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import LeagueInviteDialog from '../league/LeagueInviteDialog';

/**
 * Liga en la que solo está quien la creó: la porra no arranca hasta que se una el grupo, así que el
 * inicio lo dice y abre la misma hoja de invitar que la cabecera.
 */
export default function InviteFriendsCard({ name, joinCode }: { name: string; joinCode: string }) {
  const [inviting, setInviting] = useState(false);
  return (
    <section className="home-invite flat-panel" aria-labelledby="home-invite-title">
      <div className="min-w-0">
        <h2 id="home-invite-title" className="home-invite-title">
          Invita a tu grupo
        </h2>
        <p className="home-invite-text">
          De momento estás tú solo. Enséñales el QR o pásales el enlace y entran directos.
        </p>
      </div>
      <button type="button" className="home-status-cta" onClick={() => setInviting(true)}>
        <UserPlus size={16} strokeWidth={2} aria-hidden="true" />
        Invitar
      </button>
      {inviting && (
        <LeagueInviteDialog name={name} joinCode={joinCode} onClose={() => setInviting(false)} />
      )}
    </section>
  );
}
