import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useBackToClose } from '../hooks/useBackToClose';
import { useOnline } from '../services/connection';
import { useActiveLeague, useSession } from '../context/leagueData';
import { sortGroupsByRecent } from '../utils/groupOrder';
import { confirmAction } from '../utils/confirmAction';
import { openLeagueHome } from '../utils/openLeagueHome';
import {
  discardUnsavedChanges,
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../utils/unsavedChanges';
import { LeagueAvatar } from './Avatar';
import { getCompetitionBadge, leagueBadge } from '../utils/leagueBadge';
import { competitionLabel, poolFormatShortLabel } from '../utils/poolFormat';
import { isScoreboardLeague } from '../utils/scoreboardLeague';

/**
 * Selector de liga. `title` es el título de Inicio (foto, nombre y flecha); `compact` es solo la
 * foto, para la cabecera del resto de pantallas.
 */
/** Flecha del selector: trazo fino, del color del texto secundario. */
function Chevron({ className }: { className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export default function ActiveLeagueDropdown({
  variant = 'full',
  fallbackName = 'Liga',
}: {
  variant?: 'full' | 'compact' | 'title';
  fallbackName?: string;
}) {
  const { activeGroupId, changeGroup, isAuthenticated, choosingLeague } = useSession();
  const online = useOnline();
  const {
    activeGroupName,
    activeCompetitionName,
    activeGroupMultiCompetition,
    userGroups,
    userGroupsLoaded,
    userGroupsFailed,
  } = useActiveLeague();

  const leagueCount = userGroups?.length || 0;

  const [isOpen, setIsOpen] = useState(false);
  useBackToClose(() => setIsOpen(false), isOpen);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // La liga activa primero y, después, las visitadas más recientemente.
  const sortedGroups = useMemo(
    () => sortGroupsByRecent(userGroups || [], activeGroupId),
    [userGroups, activeGroupId],
  );
  const otherGroups = sortedGroups.filter((g) => String(g.id) !== String(activeGroupId));

  /**
   * Cambiar de liga no es una navegación que `LeaveGuard` pueda retener: con cambios de predicción
   * sin guardar se pregunta antes de cambiar. En la misma liga solo se va al inicio, y ahí sí avisa.
   */
  const selectLeague = (groupId: string) => {
    const goToLeague = () => void openLeagueHome(navigate, () => changeGroup(groupId));
    const message = unsavedChangesMessage(useUnsavedChangesStore.getState());
    if (message === null || groupId === String(activeGroupId)) {
      goToLeague();
      return;
    }
    void confirmAction(leaveDialog(message)).then((leave) => {
      if (!leave) return;
      // Ya confirmado: que la navegación al inicio no vuelva a preguntar.
      discardUnsavedChanges();
      goToLeague();
    });
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        // El foco estaba en una liga del menú que desaparece: vuelve al botón que lo abrió.
        const root = dropdownRef.current;
        if (root?.contains(document.activeElement)) root.querySelector('button')?.focus();
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Mientras llegan las ligas o se elige cuál abrir, «Crear o unirse» o «Ninguna liga» asomarían
  // un instante antes del selector.
  if (variant === 'title' && (!isAuthenticated || !userGroupsLoaded || leagueCount === 0)) {
    const name = activeGroupName || fallbackName;
    if (!isAuthenticated || userGroupsLoaded || userGroupsFailed)
      return <h1 className="home-hero-title">{name}</h1>;
    // Aún sin la lista: el nombre ya en su sitio, con el hueco del escudo, para que nada se mueva al llegar.
    return (
      <div className="league-title inline-flex items-center">
        <h1 className="home-hero-title">
          <span className="league-title-btn">
            <span className="chrome-placeholder h-[34px] w-[34px]" aria-hidden="true" />
            <span className="league-selection min-w-0">{name}</span>
            <span className="league-title-caret" aria-hidden="true" />
          </span>
        </h1>
      </div>
    );
  }

  if (isAuthenticated && (!userGroupsLoaded || choosingLeague)) {
    if (!online) return null;
    return (
      <span
        className={`chrome-placeholder h-11 ${variant === 'compact' ? 'w-11' : 'w-50'}`}
        aria-hidden="true"
      />
    );
  }

  // Sin ligas va a Mis ligas, que ofrece crear y unirse; el asistente de crear liga solo crea.
  if (isAuthenticated && leagueCount === 0) {
    if (pathname === '/mis-ligas') return null;
    return (
      <button
        type="button"
        id="btn-active-league-dropdown"
        onClick={() => navigate('/mis-ligas')}
        className="glass-btn flex items-center gap-1.5 py-1 px-2.5 min-h-11 rounded-[10px] border-dashed cursor-pointer text-[0.8125rem]"
        title="Crear o unirse a una liga"
      >
        <span className="max-w-32.5 overflow-hidden text-ellipsis whitespace-nowrap">
          Crear o unirse
        </span>
      </button>
    );
  }

  const activeGroup = (userGroups || []).find((g) => String(g.id) === String(activeGroupId));
  const currentBadge =
    activeGroup?.kind === 'POKER'
      ? '♠️'
      : isScoreboardLeague(activeGroup)
        ? '🎲'
        : getCompetitionBadge(activeCompetitionName);
  const activeImageUrl = activeGroup?.imageUrl || null;
  const displayLeagueName = activeGroupName || fallbackName;
  // Solo la competición real de la liga: sin liga (o sin dato) no se supone ninguna.
  const displayCompName = !activeGroupId
    ? 'Elige una de tus ligas'
    : activeGroup?.kind === 'POKER'
      ? 'Póker'
      : isScoreboardLeague(activeGroup)
        ? 'Juego de mesa'
        : activeGroupMultiCompetition
          ? 'Varias competiciones'
          : activeCompetitionName || '';

  return (
    <div
      className={`relative inline-flex items-center ${variant === 'title' ? 'league-title z-[20]' : 'z-[105]'}`}
      ref={dropdownRef}
    >
      {variant === 'title' ? (
        <h1 className="home-hero-title">
          <button
            type="button"
            id="btn-league-title"
            onClick={() => setIsOpen(!isOpen)}
            className="league-title-btn"
            aria-expanded={isOpen}
            title="Cambiar de liga"
          >
            <LeagueAvatar
              url={activeImageUrl}
              badge={currentBadge}
              name={displayLeagueName}
              size={34}
            />
            <span key={activeGroupId} className="league-selection min-w-0">
              {displayLeagueName}
            </span>
            <Chevron
              className={`league-title-caret ${isOpen ? '[transform:rotate(180deg)]' : '[transform:none]'}`}
            />
          </button>
        </h1>
      ) : (
        <button
          type="button"
          id="btn-active-league-dropdown"
          onClick={() => setIsOpen(!isOpen)}
          className={`glass-btn flex items-center gap-2 py-1.5 px-3 min-h-11 rounded-[10px] cursor-pointer normal-case tracking-normal font-[Inter,sans-serif] font-semibold text-[0.875rem] ${variant === 'compact' ? 'league-switch--compact' : ''}`}
          aria-expanded={isOpen}
          aria-label={variant === 'compact' ? `Cambiar de liga (${displayLeagueName})` : undefined}
          title={`Cambiar de liga (${[displayLeagueName, displayCompName].filter(Boolean).join(' · ')})`}
        >
          <LeagueAvatar
            url={activeImageUrl}
            badge={currentBadge}
            name={displayLeagueName}
            size={26}
          />
          <div
            key={activeGroupId}
            className="league-selection flex flex-col items-start text-left leading-[1.15] min-w-0"
          >
            <span className="poster-title w-full max-w-35 lg:max-w-60 overflow-hidden text-ellipsis whitespace-nowrap text-main text-[0.9375rem] tracking-[0.02em]">
              {displayLeagueName}
            </span>
            <span className="w-full text-[0.6875rem] text-muted font-medium max-w-32.5 lg:max-w-60 overflow-hidden text-ellipsis whitespace-nowrap">
              {displayCompName}
            </span>
          </div>
          <Chevron
            className={`league-switch-caret ${isOpen ? '[transform:rotate(180deg)]' : '[transform:none]'}`}
          />
        </button>
      )}

      {isOpen && (
        <div className="active-league-menu paper-panel absolute top-[calc(100%_+_8px)] rounded-[6px] shadow-[0_16px_36px_rgba(0,_0,_0,_0.6)] p-2 flex flex-col gap-1">
          <div className="league-menu-head">
            <span>Mis ligas</span>
            <span className="league-menu-count">
              {leagueCount} {leagueCount === 1 ? 'liga' : 'ligas'}
            </span>
          </div>

          <div className="active-league-list max-h-60 overflow-y-auto flex flex-col gap-[3px]">
            {/* La liga en la que estás ya se ve en el botón: la lista es solo para cambiar a otra. */}
            {otherGroups.length > 0 ? (
              otherGroups.map((g) => {
                return (
                  <button
                    className="flex items-center justify-between gap-2.5 py-2 px-2.5 rounded-[8px] cursor-pointer text-left [transition:background_0.15s_ease] w-full border border-transparent bg-transparent bg-none hover:bg-[rgb(var(--ink-rgb)/0.06)] focus-visible:bg-[rgb(var(--ink-rgb)/0.06)] text-main"
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      selectLeague(g.id.toString());
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <LeagueAvatar
                        url={g.imageUrl}
                        badge={leagueBadge(g)}
                        name={g.name}
                        size={30}
                      />
                      <div className="min-w-0 flex flex-col">
                        <span className="text-[0.875rem] overflow-hidden text-ellipsis whitespace-nowrap font-medium">
                          {g.name}
                        </span>
                        <span className="text-[0.75rem] text-muted">
                          {(g.kind === 'POKER'
                            ? ['Póker']
                            : isScoreboardLeague(g)
                              ? ['Juego de mesa']
                              : [
                                  competitionLabel(g),
                                  // Terminada, la temporada la distingue de la liga que la repite.
                                  g.seasonEnded ? `${g.season ?? 'Temporada'} terminada` : null,
                                  poolFormatShortLabel(g.poolFormat),
                                ]
                          )
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="py-3 px-2.5 text-center text-muted text-[0.8125rem]">
                {isAuthenticated
                  ? sortedGroups.length > 0
                    ? 'No tienes más ligas. Crea otra o únete con un código.'
                    : 'No te has unido a ninguna liga privada todavía.'
                  : 'Inicia sesión para unirte o ver tus ligas.'}
              </div>
            )}
          </div>

          {/* Sin sesión, Mis ligas pide iniciarla antes de crear o unirse. */}
          <div className="league-menu-actions">
            {[
              { label: 'Crear liga', to: isAuthenticated ? '/crear-liga' : '/mis-ligas' },
              {
                label: 'Unirse con código',
                to: isAuthenticated ? '/mis-ligas?unirse' : '/mis-ligas',
              },
            ].map(({ label, to }) => (
              <button
                key={label}
                className="league-menu-action"
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  navigate(to);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
