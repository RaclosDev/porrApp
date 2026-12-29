import ActiveLeagueDropdown from './ActiveLeagueDropdown';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import React, { useState, useEffect, Suspense } from 'react';
import { lazyPage } from '../services/chunkReload';
import { useOnline } from '../services/connection';
import { useActiveLeague, usePredictionViewer, useSession } from '../context/leagueData';
import type { SettingsSection } from './ProfileSettingsModal';
import { useAppStore } from '../store/useAppStore';
import MobileBottomNav from './MobileBottomNav';
import ErrorBoundary from './ErrorBoundary';
import DemoBanner from './layout/DemoBanner';
import DemoBar from '../demo/DemoBar';
import { DEMO, EMBED } from '../demo/mode';
import FillBracketButton from './layout/FillBracketButton';
import MainNav from './layout/MainNav';
import HeaderActions from './layout/HeaderActions';
import PublicHeader from './landing/PublicHeader';
import { usePageLocation } from './landing/authOverlay';
import { LANDING_PAGE_CLASS } from './landing/pageClass';
import InstallBanner from './layout/InstallBanner';
import PushReminderPrompt from './layout/PushReminderPrompt';
import PasskeyPrompt from './layout/PasskeyPrompt';
import AndroidUpdatePrompt from './layout/AndroidUpdatePrompt';
import { usePasskeyPrompt } from '../hooks/usePasskeyPrompt';
import { useAnalyticsConsentPending } from './layout/CookieConsent';
import { promptInstall } from '../services/installPrompt';
import { useInstallState } from '../hooks/useInstallState';
import { useSessionHandoffPending } from '../hooks/useSessionHandoffPending';
import { useIosSessionHandoff } from '../hooks/useIosSessionHandoff';
import { leagueNavItems, showsFillBracketButton } from './layout/leagueNav';
import { CONTENT_PAGES } from '../seo/pages';
import { reportAndroidAppVersion } from '../services/androidApp';
import { recordAndroidAppVersion } from '../services/endpoints/users';
import { usePageFade } from '../hooks/usePageFade';
import { safeLocal } from '../services/safeStorage';
import { hasUnsentDrafts } from '../utils/drafts';
import { confirmAction } from '../utils/confirmAction';
import { useContentReady } from '../hooks/useContentReady';
import { useDialogOpen } from '../hooks/useDialogOpen';

// Los ajustes del perfil se descargan al abrirlos (o al pedir completar el perfil), no al cargar la app.
const ProfileSettingsModal = lazyPage(() => import('./ProfileSettingsModal'));

const PredictionViewer = lazyPage(() => import('./PredictionViewer'));

/** Páginas a las que puede ir quien tiene sesión pero aún no tiene ninguna liga. */
const noLeagueAllowed = (pathname: string) =>
  pathname === '/mis-ligas' ||
  pathname === '/crear-liga' ||
  pathname.startsWith('/torneos/') ||
  pathname.startsWith('/t/') ||
  pathname.startsWith('/join/') ||
  // Una liga de juegos de mesa se crea aunque no haya ninguna otra liga.
  pathname === '/marcador/nuevo' ||
  pathname === '/activar-avisos' ||
  pathname === '/tester-android' ||
  pathname === '/poker/nueva' ||
  pathname.startsWith('/linkedin');

/**
 * Componente Layout principal que envuelve a todas las rutas.
 * Contiene la barra de navegación superior (Header), el manejo de autenticación global (Google Login),
 * el banner de instalación PWA, y el visor global de porras (PredictionViewer).
 *
 * @component
 */
function Layout({ children }: { children: React.ReactNode }) {
  const { userName, isDemoMode, exitDemoMode, isAuthenticated } = useSession();
  const { viewerPredictionId } = usePredictionViewer();
  const { leagueKind, userGroups, userGroupsLoaded } = useActiveLeague();
  const online = useOnline();
  const navigate = useNavigate();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  // Ajustes de cuenta abiertos y en qué sección: «Avisos» abre directamente la suya.
  const [profileSettings, setProfileSettings] = useState<SettingsSection | null>(null);
  const [pushPromptVisible, setPushPromptVisible] = useState(false);
  const showProfileSettings = profileSettings != null;
  const handleLogout = async () => {
    if (
      hasUnsentDrafts(userId) &&
      !(await confirmAction({
        title: '¿Cerrar sesión?',
        message: 'Se borrarán tus predicciones sin enviar.',
        confirmLabel: 'Cerrar sesión',
      }))
    )
      return;
    logout();
    navigate('/', { replace: true });
  };
  const profileSetupCompleted = useAppStore((state) => state.profileSetupCompleted);
  const userAvatarUrl = useAppStore((state) => state.userAvatarUrl);
  const isAdmin = useAppStore((state) => state.isAdmin);
  const userId = useAppStore((state) => state.userId);
  const logout = useAppStore((state) => state.logout);

  const installState = useInstallState();
  const [installBannerDismissed, setInstallBannerDismissed] = useState(
    () => safeLocal.getItem('pwa_banner_dismissed') === 'true',
  );
  // El aviso de cookies va primero; los demás avisos inferiores esperan a que se resuelva.
  const consentPending = useAnalyticsConsentPending();
  const showInstallBanner = !installBannerDismissed && installState === 'native' && !consentPending;

  const isUserLoggedIn = isAuthenticated && Boolean(userName);
  const sessionPending = useSessionHandoffPending();
  useIosSessionHandoff();

  // Con el acceso abierto encima, la maqueta es la de la página de debajo.
  const location = usePageLocation();
  const { pathname } = useLocation();
  const mainRef = usePageFade<HTMLElement>(location.pathname);
  const isDemo = isDemoMode;
  // Páginas de acceso: /login (entrar) y /registro (crear la cuenta).
  const isAuthPage = location.pathname === '/login' || location.pathname === '/registro';
  const isLegalPage = location.pathname === '/aviso-legal' || location.pathname === '/privacidad';

  // La portada es la portada aunque quede guardado el modo demo de una visita anterior: sin
  // sesión, «/» siempre muestra la landing, sin la barra ni el menú de la demo.
  const isLanding = location.pathname === '/' && !isUserLoggedIn;
  // Portada, páginas de contenido y legales van sobre la pared de la portada: sin sesión, la cabecera también.
  const isPublicLegal = !isUserLoggedIn && !isDemo && isLegalPage;
  // Una invitación y activar los avisos van sobre el mismo muro que el acceso, también con la sesión puesta.
  const isWallCard =
    location.pathname.startsWith('/join/') ||
    location.pathname === '/activar-avisos' ||
    location.pathname === '/tester-android';
  const isPaperHeader =
    isWallCard ||
    (!isUserLoggedIn &&
      (isLanding ||
        isAuthPage ||
        isPublicLegal ||
        (!isDemo && CONTENT_PAGES.some((page) => page.path === location.pathname))));
  // En la pantalla de acceso/invitación no mostrar la navegación global: la propia
  // pantalla ya contiene el acceso con Google y el contexto de la invitación.
  const isInviteAuthScreen =
    location.pathname.startsWith('/t/') ||
    location.pathname.startsWith('/torneos/') ||
    isWallCard ||
    (!isUserLoggedIn && location.pathname === '/mis-ligas') ||
    isAuthPage;

  // Con sesión iniciada pero sin ninguna liga, la navegación queda bloqueada:
  // solo se puede crear o unirse a una liga desde Mis Ligas.
  const isNavLocked =
    isAuthenticated && userGroupsLoaded && userGroups.length === 0 && !isLanding && !isDemo;

  // Un usuario autenticado sin ninguna liga solo puede crear o unirse a una.
  const isNoLeagueAllowedPath = noLeagueAllowed(location.pathname);
  // Los pasos de crear una porra y las pantallas de crear una liga de póker o de juegos llevan sus
  // botones en una barra fija al pie: el menú inferior los taparía.
  const isLeagueWizard =
    (location.pathname === '/crear-liga' && /[?&](paso|creada)=/.test(location.search)) ||
    location.pathname === '/poker/nueva' ||
    location.pathname === '/marcador/nuevo';

  // Los permisos de notificación van tras completar el perfil y el consentimiento de cookies.
  // Los avisos de instalación y llave de acceso esperan a que se cierre esa petición.
  const bottomPromptFree = !showInstallBanner && !isLanding && !consentPending;
  const contentReady = useContentReady();
  const dialogOpen = useDialogOpen();
  const passkeyPrompt = usePasskeyPrompt(
    userId,
    isUserLoggedIn &&
      !isDemo &&
      !pushPromptVisible &&
      bottomPromptFree &&
      profileSetupCompleted !== false &&
      !showProfileSettings,
    contentReady && !dialogOpen,
  );

  useEffect(() => {
    if (!isNavLocked || isNoLeagueAllowedPath) return;
    // Al entrar, la sesión se aplica antes que la navegación en curso (p. ej. a crear la liga):
    // si la URL ya apunta a una página permitida, no se pisa.
    if (noLeagueAllowed(window.location.pathname)) return;
    navigate('/mis-ligas', { replace: true });
  }, [isNavLocked, isNoLeagueAllowedPath, navigate]);

  useEffect(() => {
    if (!isUserLoggedIn || !userId || isDemo) return;
    const report = () => {
      if (document.visibilityState === 'visible')
        reportAndroidAppVersion(userId, recordAndroidAppVersion);
    };
    report();
    // Volver a la app sin cargarla de nuevo también es abrirla.
    document.addEventListener('visibilitychange', report);
    return () => document.removeEventListener('visibilitychange', report);
  }, [isUserLoggedIn, userId, isDemo]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false);
        // El foco estaba dentro del menú que desaparece: vuelve al botón que lo abrió.
        if (document.activeElement?.closest('.profile-menu'))
          document.getElementById('btn-profile-menu')?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleInstallClick = () => {
    void promptInstall();
  };

  const handleDismissBanner = () => {
    safeLocal.setItem('pwa_banner_dismissed', 'true');
    setInstallBannerDismissed(true);
  };

  return (
    <>
      {/* En el visor de la portada sobra: la portada ya dice que es una demo y le quitaría pantalla. */}
      {DEMO && !EMBED && <DemoBar />}
      {isDemo && !isUserLoggedIn && !isLanding && !isAuthPage && (
        <DemoBanner exitDemoMode={exitDemoMode} navigate={navigate} />
      )}

      {isPaperHeader ? (
        <PublicHeader auth={isAuthPage} bare={isWallCard} />
      ) : (
        <header className="top-bar">
          <div className="header-left">
            <div className="header-title-row flex items-center gap-[15px] flex-nowrap">
              <NavLink
                to={isUserLoggedIn ? '/' : isDemo ? '/demo' : '/'}
                className="header-brand-link"
                onClick={(e) => {
                  if (isNavLocked) e.preventDefault();
                }}
                aria-disabled={isNavLocked || undefined}
              >
                <span>PorrApp</span>
              </NavLink>

              {isInviteAuthScreen || (!isUserLoggedIn && !isDemo) ? null : isDemo ? (
                <span className="ink-stamp ink-stamp-sm ink-stamp-ink inline-block min-w-0 truncate">
                  Demo
                </span>
              ) : (
                <>
                  <ActiveLeagueDropdown variant="compact" />

                  {showsFillBracketButton(leagueKind) && <FillBracketButton locked={isNavLocked} />}
                </>
              )}
            </div>
          </div>

          {!isInviteAuthScreen && (
            <MainNav items={leagueNavItems(leagueKind, isDemo, online)} isNavLocked={isNavLocked} />
          )}

          {!isInviteAuthScreen && (
            <HeaderActions
              isUserLoggedIn={isUserLoggedIn}
              sessionPending={sessionPending}
              navigate={navigate}
              onLogout={handleLogout}
              setShowProfileMenu={setShowProfileMenu}
              onOpenSettings={setProfileSettings}
              showProfileMenu={showProfileMenu}
              showNotificationBell={isUserLoggedIn && !isDemo}
              userAvatarUrl={userAvatarUrl}
              isAdmin={isAdmin}
              userId={userId}
              userName={userName}
            />
          )}
        </header>
      )}

      <main
        ref={mainRef}
        className={`app-container${isPaperHeader ? ' app-container--public' : ''}${isPaperHeader ? '' : ' has-mobile-bottom-nav'}`}
      >
        {/* Si falla una pantalla, el menú sigue en pie y se puede ir a otra. */}
        <ErrorBoundary screen={pathname}>
          {isNavLocked && !isNoLeagueAllowedPath ? null : isPublicLegal ? (
            // El pie lo pinta la propia página legal: si fuera aquí, saldría arriba mientras su texto
            // llega y daría un salto al llegar.
            <div className={LANDING_PAGE_CLASS}>{children}</div>
          ) : (
            children
          )}
        </ErrorBoundary>
      </main>

      {(showProfileSettings ||
        (isUserLoggedIn && !isDemo && !isInviteAuthScreen && profileSetupCompleted === false)) && (
        <Suspense fallback={null}>
          <ProfileSettingsModal
            onboarding={!showProfileSettings && profileSetupCompleted === false}
            section={profileSettings ?? 'profile'}
            onLogout={handleLogout}
            onClose={() => setProfileSettings(null)}
          />
        </Suspense>
      )}

      {/* Las páginas públicas (portada, contenido, legales) no son la app: sin su barra inferior. */}
      {!isPaperHeader && !isInviteAuthScreen && !isLeagueWizard && <MobileBottomNav />}

      {passkeyPrompt.show && <PasskeyPrompt userId={userId} onDone={passkeyPrompt.done} />}
      {isUserLoggedIn && userId && !isDemo && (
        <PushReminderPrompt
          key={userId}
          userId={userId}
          canPrompt={
            !consentPending &&
            !isInviteAuthScreen &&
            profileSetupCompleted !== false &&
            !showProfileSettings
          }
          onVisibilityChange={setPushPromptVisible}
        />
      )}

      {isUserLoggedIn && !pushPromptVisible && !passkeyPrompt.due && bottomPromptFree && (
        <AndroidUpdatePrompt canSuggest={!isWallCard} />
      )}

      {showInstallBanner && !pushPromptVisible && !dialogOpen && (
        <InstallBanner
          handleDismissBanner={handleDismissBanner}
          handleInstallClick={handleInstallClick}
        />
      )}

      {viewerPredictionId && (
        <Suspense fallback={null}>
          <PredictionViewer />
        </Suspense>
      )}
    </>
  );
}

export default Layout;
