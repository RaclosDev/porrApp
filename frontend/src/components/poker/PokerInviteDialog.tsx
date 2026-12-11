import { Check, Copy } from 'lucide-react';
import SheetDialog from '../SheetDialog';
import TrackerQr from '../tracker/TrackerQr';
import PokerFreeTable from './PokerFreeTable';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { copyWithToast, joinLink } from '../../utils/leagueInvite';
import { upcomingTournamentWhen } from './pokerFormat';

interface Props {
  league: { name: string; joinCode: string; admin?: boolean; everyoneOrganizes?: boolean };
  /** Solo para la administración: abre o cierra la organización de torneos a todos los miembros. */
  onEveryoneOrganizes?: (everyone: boolean) => void;
  busy?: boolean;
  /** Con torneo, el enlace además apunta a quien lo abre a ese torneo. */
  tournament?: { id: number; date: string; time?: string | null };
  onClose: () => void;
}

/**
 * Invitar a la liga o a un torneo: el crupier enseña el QR en un cartel y debajo van el código y los
 * enlaces. El enlace de un torneo une a la liga si hace falta y apunta al torneo.
 */
export default function PokerInviteDialog({
  league,
  onEveryoneOrganizes,
  busy,
  tournament,
  onClose,
}: Props) {
  const link = joinLink(league.joinCode, tournament?.id);
  const message = tournament
    ? `Torneo de póker de ${league.name}, ${upcomingTournamentWhen(tournament)}. Apúntate aquí:`
    : `Únete a ${league.name}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  // Qué botón acaba de copiar: durante 2 s dice «Copiado» con un ✓.
  const [copied, flag] = useCopiedFlag<'code' | 'link'>();

  return (
    <SheetDialog
      title={tournament ? 'Invitar al torneo' : 'Invitar a la liga'}
      onClose={onClose}
      className="poker-invite-sheet"
    >
      <div className="sheet-dialog-body poker">
        <PokerFreeTable
          className="poker-invite"
          heading={
            tournament
              ? `¡Te guardo sitio! ${upcomingTournamentWhen(tournament)}`
              : '¡Siéntate a la mesa!'
          }
          title={null}
          holding
        >
          <div className="poker-invite-sign">
            <TrackerQr
              link={link}
              name={league.name}
              label={
                tournament
                  ? `Código QR para apuntarse al torneo de ${league.name}`
                  : `Código QR para unirse a ${league.name}`
              }
            />
            <span className="poker-invite-sign-text">
              {tournament ? 'Escanéalo y quedas apuntado' : 'Escanéalo para entrar'}
            </span>
          </div>
          {!tournament && (
            <button
              type="button"
              className="poker-invite-code"
              aria-label={`Copiar el código ${league.joinCode}`}
              onClick={async () => {
                if (await copyWithToast(league.joinCode, `Código ${league.joinCode} copiado`)) {
                  flag('code');
                }
              }}
            >
              <span className="poker-invite-code-label">
                {copied === 'code' ? 'Copiado' : 'Código'}
              </span>
              <span className="poker-invite-code-value">{league.joinCode}</span>
              <span className="icon-swap" key={copied === 'code' ? 'ok' : 'copy'}>
                {copied === 'code' ? (
                  <Check size={18} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Copy size={18} strokeWidth={2} aria-hidden="true" />
                )}
              </span>
            </button>
          )}
          <div className="poker-invite-actions">
            {canShare && (
              <button
                type="button"
                className="glass-btn primary-btn"
                onClick={() =>
                  void navigator
                    .share({ title: league.name, text: message, url: link })
                    .catch(() => {})
                }
              >
                Compartir
              </button>
            )}
            <button
              type="button"
              className="glass-btn"
              onClick={async () => {
                if (await copyWithToast(link, 'Enlace copiado')) flag('link');
              }}
            >
              {copied === 'link' ? (
                <span className="icon-swap">
                  <Check size={16} strokeWidth={2.25} aria-hidden="true" /> Copiado
                </span>
              ) : (
                'Copiar enlace'
              )}
            </button>
            <button
              type="button"
              className="glass-btn"
              onClick={() =>
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(tournament ? `${message} ${link}` : link)}`,
                  '_blank',
                  'noopener,noreferrer',
                )
              }
            >
              WhatsApp
            </button>
          </div>
          {!tournament && league.admin && onEveryoneOrganizes && (
            <label className="poker-invite-organizing">
              <span>
                <strong>Todos organizan</strong>
                <small>
                  {league.everyoneOrganizes
                    ? 'Cualquier miembro prepara, edita y dirige los torneos.'
                    : 'Solo la administración y quien organiza preparan los torneos.'}
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(league.everyoneOrganizes)}
                disabled={busy}
                onChange={(event) => onEveryoneOrganizes(event.target.checked)}
              />
            </label>
          )}
        </PokerFreeTable>
      </div>
    </SheetDialog>
  );
}
