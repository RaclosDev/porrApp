import { Check, Link2, Send } from 'lucide-react';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { copyWithToast, joinLink, shareJoinLinkOnWhatsApp } from '../../utils/leagueInvite';

/**
 * Liga en la que solo está quien la creó: la porra no arranca hasta que se una el grupo, así que el
 * inicio lo dice y deja compartir la invitación sin ir a buscar el código.
 */
export default function InviteFriendsCard({ joinCode }: { joinCode: string }) {
  const [copied, flag] = useCopiedFlag<'link'>();
  return (
    <section className="home-invite flat-panel" aria-labelledby="home-invite-title">
      <div className="min-w-0">
        <h2 id="home-invite-title" className="home-invite-title">
          Invita a tu grupo
        </h2>
        <p className="home-invite-text">
          De momento estás tú solo. Pásales el enlace y entran directos a la liga.
        </p>
      </div>
      <div className="home-invite-actions">
        <button
          type="button"
          className="home-status-cta"
          onClick={() => shareJoinLinkOnWhatsApp(joinCode)}
        >
          <Send size={16} strokeWidth={2} aria-hidden="true" />
          WhatsApp
        </button>
        <button
          type="button"
          className="glass-btn home-invite-copy"
          onClick={async () => {
            if (await copyWithToast(joinLink(joinCode), 'Enlace copiado')) flag('link');
          }}
        >
          {copied === 'link' ? (
            <span className="icon-swap">
              <Check size={16} strokeWidth={2} aria-hidden="true" />
            </span>
          ) : (
            <Link2 size={16} strokeWidth={2} aria-hidden="true" />
          )}
          {copied === 'link' ? 'Copiado' : 'Copiar enlace'}
        </button>
      </div>
    </section>
  );
}
