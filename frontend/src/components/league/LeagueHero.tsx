import { Suspense, useState, type ReactNode } from 'react';
import { lazyPage } from '../../services/chunkReload';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ScrollText, Settings, Trophy, UserPlus } from 'lucide-react';
import { useActiveLeague, useSession } from '../../context/leagueData';
import ActiveLeagueDropdown from '../ActiveLeagueDropdown';
import LeagueRulesModal from '../LeagueRulesModal';
import LeagueInviteDialog from './LeagueInviteDialog';

// La calculadora trae sus cuentas y sus estilos: se descarga al abrirla por primera vez.
const PrizesDialog = lazyPage(() => import('./prizes/PrizesDialog'));

interface Props {
  fallbackName: string;
  /** Las etiquetas propias de cada clase de liga: competición, plan, cuántos juegan. */
  children?: ReactNode;
  /** Invitar abre la hoja común; quien tiene la suya (el póker invita también a torneos) la pasa aquí. */
  invite?: () => void;
  /** Código de invitación, si la pantalla lo conoce mejor que la lista de ligas. */
  inviteCode?: string | null;
}

/**
 * Cabecera del inicio de cualquier liga: el nombre con el selector, las etiquetas de su clase y,
 * siempre en el mismo sitio, Reglas, Premios (en las porras), Invitar y —para quien administra— Administrar.
 */
export default function LeagueHero({ fallbackName, children, invite, inviteCode }: Props) {
  const { activeGroupId, userId } = useSession();
  const { activeGroupName, activeGroupRules, userGroups } = useActiveLeague();
  const navigate = useNavigate();
  const [showRules, setShowRules] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  // Administrar lleva aquí con `?premios=1` para apuntar los cobros.
  const [params, setParams] = useSearchParams();
  const [prizesOpen, setPrizesOpen] = useState(false);
  const showPrizes = prizesOpen || params.has('premios');
  const closePrizes = () => {
    setPrizesOpen(false);
    if (!params.has('premios')) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('premios');
        return next;
      },
      { replace: true },
    );
  };
  const league = userGroups?.find((group) => String(group.id) === String(activeGroupId));
  const administers = Boolean(
    league &&
    userId &&
    (String(league.adminUserId) === String(userId) ||
      league.adminUserIds?.some((id) => String(id) === String(userId))),
  );

  const code = inviteCode ?? league?.joinCode;
  // Solo entre sus miembros: una liga pública no juega dinero, y el póker lleva sus propios premios.
  const hasPrizes = Boolean(league && (league.kind ?? 'POOL') === 'POOL' && !league.publicLeague);

  return (
    <header className="home-hero flat-panel">
      <div className="home-hero-info">
        <ActiveLeagueDropdown variant="title" fallbackName={fallbackName} />
        <div className="home-hero-pills is-meta">
          {children}
          <div className="home-hero-actions">
            {activeGroupId && (
              <button
                type="button"
                className="home-hero-rules"
                aria-haspopup="dialog"
                onClick={() => setShowRules(true)}
              >
                <ScrollText size={15} strokeWidth={2.25} aria-hidden="true" />
                <span className="home-hero-action-label">Reglas</span>
              </button>
            )}
            {hasPrizes && (
              <button
                type="button"
                className="home-hero-rules"
                aria-haspopup="dialog"
                onClick={() => setPrizesOpen(true)}
              >
                <Trophy size={15} strokeWidth={2.25} aria-hidden="true" />
                <span className="home-hero-action-label">Premios</span>
              </button>
            )}
            {(invite || code) && (
              <button
                type="button"
                className="home-hero-rules"
                aria-haspopup="dialog"
                onClick={invite ?? (() => setShowInvite(true))}
              >
                <UserPlus size={15} strokeWidth={2.25} aria-hidden="true" />
                <span className="home-hero-action-label">Invitar</span>
              </button>
            )}
            {administers && (
              <button
                type="button"
                className="home-hero-rules"
                onClick={() =>
                  void navigate(`/mis-ligas?administrar=${activeGroupId}&desde=inicio`)
                }
              >
                <Settings size={15} strokeWidth={2.25} aria-hidden="true" />
                <span className="home-hero-action-label">Administrar</span>
              </button>
            )}
          </div>
        </div>
      </div>
      {showRules && (
        <LeagueRulesModal
          group={{ ...league, id: activeGroupId, name: activeGroupName, rules: activeGroupRules }}
          onClose={() => setShowRules(false)}
        />
      )}
      {showPrizes && hasPrizes && league && (
        <Suspense fallback={null}>
          <PrizesDialog league={league} administers={administers} onClose={closePrizes} />
        </Suspense>
      )}
      {showInvite && code && (
        <LeagueInviteDialog
          name={activeGroupName || fallbackName}
          joinCode={code}
          onClose={() => setShowInvite(false)}
        />
      )}
    </header>
  );
}
