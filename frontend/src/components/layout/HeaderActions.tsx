import { Bell, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { useState } from 'react';
import { UserAvatar } from '../Avatar';
import InstallAppButton from './InstallAppButton';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';
import SupportDialog from '../LazySupportDialog';
import HeaderSupportButton, { BeerIcon } from './HeaderSupportButton';
import { isAndroidApp } from '../../services/androidApp';
import { useBackToClose } from '../../hooks/useBackToClose';
import type { NavigateFunction } from 'react-router-dom';
import type { SettingsSection } from '../ProfileSettingsModal';

interface HeaderActionsProps {
  isUserLoggedIn: boolean;
  /** Aún se está recuperando la sesión de Safari: sin botones de acceso que luego desaparecen. */
  sessionPending?: boolean;
  navigate: NavigateFunction;
  onLogout: () => void;
  setShowProfileMenu: (show: boolean) => void;
  /** Abre los ajustes de cuenta en una sección: la cuenta o los avisos. */
  onOpenSettings: (section: SettingsSection) => void;
  showProfileMenu: boolean;
  /** Campana de avisos: solo con sesión real, no en la demo. */
  showNotificationBell: boolean;
  userAvatarUrl: string;
  /** Cuenta de administrador: el menú ofrece el panel de gestión. */
  isAdmin?: boolean;
  userId: string;
  userName: string;
}

/** Entradas del menú de cuenta que abren los ajustes, cada una en su sección. */
const SETTINGS_ENTRIES: { section: SettingsSection; label: string }[] = [
  { section: 'profile', label: 'Ajustes de cuenta' },
  { section: 'reminders', label: 'Avisos' },
];

/** Parte derecha de la cabecera: acceso, instalar la app, avisos y menú de perfil. */
export default function HeaderActions({
  isUserLoggedIn,
  sessionPending = false,
  navigate,
  onLogout,
  setShowProfileMenu,
  onOpenSettings,
  showProfileMenu,
  showNotificationBell,
  userAvatarUrl,
  isAdmin = false,
  userId,
  userName,
}: HeaderActionsProps) {
  const [showSupport, setShowSupport] = useState(false);
  useBackToClose(() => setShowProfileMenu(false), showProfileMenu);
  // La opción pulsada se va con el menú: con el foco en su botón, la ventana se lo devuelve al cerrarse.
  const leaveMenu = () => {
    document.getElementById('btn-profile-menu')?.focus();
    setShowProfileMenu(false);
  };

  return (
    <div className="header-right flex justify-end items-center gap-2.5 relative">
      {!isUserLoggedIn ? (
        sessionPending ? null : (
          <div className="flex items-center gap-2">
            <button
              id="btn-login-header"
              type="button"
              onClick={() => navigate('/login')}
              className="glass-btn header-paper-action h-11 py-0 px-4 text-[0.875rem] flex items-center justify-center gap-2 whitespace-nowrap"
              title="Iniciar sesión"
            >
              <span>Iniciar sesión</span>
            </button>
          </div>
        )
      ) : (
        <>
          <SupportDialog open={showSupport} onClose={() => setShowSupport(false)} />
          <HeaderSupportButton />
          <InstallAppButton />
          {showNotificationBell && (
            <NotificationBell onOpenSettings={() => onOpenSettings('reminders')} />
          )}
          <button
            id="btn-profile-menu"
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className="glass-btn size-[44px] min-h-0 rounded-full p-0 flex items-center justify-center cursor-pointer shrink-0"
            title="Menú de usuario"
            aria-label="Menú de usuario"
            aria-expanded={showProfileMenu}
          >
            <UserAvatar url={userAvatarUrl} userId={userId} name={userName} size={34} />
          </button>

          {showProfileMenu && (
            <div className="profile-menu paper-panel album-sheet absolute top-full right-0 p-2 mt-2.5 z-[100] w-60 max-w-[85vw] flex flex-col">
              <div className="flex items-center gap-3 px-2.5 py-2">
                <UserAvatar url={userAvatarUrl} userId={userId} name={userName} size={32} />
                <div className="overflow-hidden font-bold text-main text-[0.9375rem] text-ellipsis whitespace-nowrap">
                  {userName || 'Usuario'}
                </div>
              </div>

              {SETTINGS_ENTRIES.map(({ section, label }) => (
                <button
                  key={section}
                  type="button"
                  onClick={() => {
                    leaveMenu();
                    onOpenSettings(section);
                  }}
                  className="profile-menu-item"
                >
                  {section === 'reminders' ? (
                    <Bell size={20} aria-hidden="true" />
                  ) : (
                    <UserRound size={20} aria-hidden="true" />
                  )}
                  {label}
                </button>
              ))}

              <ThemeToggle />

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    navigate('/gestion-7k2q');
                  }}
                  className="profile-menu-item"
                >
                  <ShieldCheck size={20} aria-hidden="true" />
                  Panel de gestión
                </button>
              )}

              {!isAndroidApp() && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => {
                    leaveMenu();
                    setShowSupport(true);
                  }}
                  className="profile-menu-item"
                >
                  <BeerIcon size={20} />
                  Apoyar el proyecto
                </button>
              )}

              <button
                type="button"
                className="profile-menu-item is-danger"
                onClick={() => {
                  setShowProfileMenu(false);
                  onLogout();
                }}
              >
                <LogOut size={20} aria-hidden="true" />
                Cerrar sesión
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
