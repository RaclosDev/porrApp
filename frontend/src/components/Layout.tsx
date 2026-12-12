import ActiveLeagueDropdown from './ActiveLeagueDropdown';
import { NavLink, useNavigate } from 'react-router-dom';
import React, { useState, useEffect, Suspense } from 'react';
import { lazyPage } from '../services/chunkReload';
import { useAppContext } from '../context/AppContext';
import { useMyLeaguePrediction } from '../hooks/useLeaguePredictions';
import ProfileSettingsModal, { type SettingsSection } from './ProfileSettingsModal';
import { useAppStore } from '../store/useAppStore';
import MobileBottomNav from './MobileBottomNav';
import DemoBanner from './layout/DemoBanner';
import DemoBar from '../demo/DemoBar';
import { DEMO, EMBED } from '../demo/mode';
import MainNav from './layout/MainNav';
import HeaderActions from './layout/HeaderActions';
import PublicHeader from './landing/PublicHeader';
import { usePageLocation } from './landing/authOverlay';
import SiteFooter from './landing/SiteFooter';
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
import { isAndroidApp, reportAndroidAppVersion } from '../services/androidApp';
import { recordAndroidAppVersion } from '../services/endpoints/users';
import { ArrowLeft } from 'lucide-react';
import { usePageFade } from '../hooks/usePageFade';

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
  const {
    userName,
    viewerPredictionId,
    leagueKind,
    loading,
    isDemoMode,
    exitDemoMode,
    isAuthenticated,
    userGroups,
    userGroupsLoaded,
  } = useAppContext();
  // Basta con los pronósticos propios: la lista de toda la liga solo la piden las pantallas que la usan.
  const myPrediction = useMyLeaguePrediction();
  const navigate = useNavigate();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  // Ajustes de cuenta abiertos y en qué sección: «Avisos» abre directamente la suya.
  const [profileSettings, setProfileSettings] = useState<SettingsSection | null>(null);
  const [pushPromptVisible, setPushPromptVisible] = useState(false);
  const showProfileSettings = profileSettings != null;
  const handleLogout = () => {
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
    () => localStorage.getItem('pwa_banner_dismissed') === 'true',
  );
  // El aviso de cookies va primero; los demás avisos inferiores esperan a que se resuelva.
  const consentPending = useAnalyticsConsentPending();
  const showInstallBanner = !installBannerDismissed && installState === 'native' && !consentPending;

  const isUserLoggedIn = isAuthenticated && Boolean(userName);
  const sessionPending = useSessionHandoffPending();
  useIosSessionHandoff();

  // Con el acceso abierto encima, la maqueta es la de la página de debajo.
  const location = usePageLocation();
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
  const isPaperHeader =
    !isUserLoggedIn &&
    (isLanding ||
      isAuthPage ||
      isPublicLegal ||
      (!isDemo && CONTENT_PAGES.some((page) => page.path === location.pathname)));
  // En la pantalla de acceso/invitación no mostrar la navegación global: la propia
  // pantalla ya contiene el acceso con Google y el contexto de la invitación.
  const isInviteAuthScreen =
    location.pathname.startsWith('/t/') ||
    location.pathname.startsWith('/torneos/') ||
    location.pathname.startsWith('/join/') ||
    (!isUserLoggedIn && location.pathname === '/mis-ligas') ||
    isAuthPage;

  // Con sesión iniciada pero sin ninguna liga, la navegación queda bloqueada:
  // solo se puede crear o unirse a una liga desde Mis Ligas.
  const isNavLocked =
    isAuthenticated && userGroupsLoaded && userGroups.length === 0 && !isLanding && !isDemo;

  // Un usuario autenticado sin ninguna liga solo puede crear o unirse a una.
  const isNoLeagueAllowedPath = noLeagueAllowed(location.pathname);

  // Los permisos de notificación van tras completar el perfil y el consentimiento de cookies.
  // Los avisos de instalación y llave de acceso esperan a que se cierre esa petición.
  const bottomPromptFree = !showInstallBanner && !isLanding && !consentPending;
  const passkeyPrompt = usePasskeyPrompt(
    userId,
    isUserLoggedIn &&
      !isDemo &&
      !pushPromptVisible &&
      bottomPromptFree &&
      profileSetupCompleted !== false &&
      !showProfileSettings,
  );

  useEffect(() => {
    if (!isNavLocked || isNoLeagueAllowedPath) return;
    // Al entrar, la sesión se aplica antes que la navegación en curso (p. ej. a crear la liga):
    // si la URL ya apunta a una página permitida, no se pisa.
    if (noLeagueAllowed(window.location.pathname)) return;
    navigate('/mis-ligas', { replace: true });
  }, [isNavLocked, isNoLeagueAllowedPath, navigate]);

  useEffect(() => {
    if (isUserLoggedIn && userId && !isDemo)
      reportAndroidAppVersion(userId, recordAndroidAppVersion);
  }, [isUserLoggedIn, userId, isDemo]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleInstallClick = () => {
    void promptInstall();
  };

  const handleDismissBanner = () => {
    localStorage.setItem('pwa_banner_dismissed', 'true');
    setInstallBannerDismissed(true);
  };

  // La app de Google Play pinta su propio acceso a pantalla completa, sin cabecera ni barra inferior.
  if (!isUserLoggedIn && (isAuthPage || location.pathname === '/') && isAndroidApp()) {
    return <main className="app-container app-container--app-auth">{children}</main>;
  }

  // Aviso legal y privacidad desde ese acceso: siguen a pantalla completa, con «Volver» en vez de la
  // cabecera y el menú de la web.
  if (!isUserLoggedIn && isLegalPage && isAndroidApp()) {
    return (
      <main className="app-container app-container--app-auth">
        <div className="landing-page fam app-auth app-auth--page">
          <button
            type="button"
            className="app-auth__back"
            aria-label="Volver"
            onClick={() => {
              // Abierta directamente (sin historial dentro de la app) vuelve al acceso.
              if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
              else navigate('/', { replace: true });
            }}
          >
            <ArrowLeft size={24} aria-hidden="true" />
          </button>
          {children}
        </div>
      </main>
    );
  }

  return (
    <>
      {/* En el visor de la portada sobra: la portada ya dice que es una demo y le quitaría pantalla. */}
      {DEMO && !EMBED && <DemoBar />}
      {isDemo && !isUserLoggedIn && !isLanding && !isAuthPage && (
        <DemoBanner exitDemoMode={exitDemoMode} navigate={navigate} />
      )}

      {isPaperHeader ? (
        <PublicHeader auth={isAuthPage} />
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

                  {loading ||
                  !showsFillBracketButton(leagueKind) ||
                  (userName && myPrediction) ? null : (
                    <button
                      id="btn-complete-my-prediction-header"
                      className={`glass-btn primary-btn header-porra-cta py-1.5 px-3.5 min-h-9.5 rounded-[10px] font-bold text-[0.85rem] whitespace-nowrap ${isNavLocked ? 'cursor-not-allowed' : 'cursor-pointer'} ${isNavLocked ? 'opacity-[0.4]' : 'opacity-[1]'}`}
                      onClick={() => navigate('/prediction')}
                      disabled={isNavLocked}
                      aria-label="Rellenar mi porra"
                      title="Rellenar mi porra"
                    >
                      <span className="header-porra-cta-label">Rellenar mi porra</span>
                      <span className="header-porra-cta-short" aria-hidden="true">
                        Rellenar
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {!isInviteAuthScreen && (
            <MainNav items={leagueNavItems(leagueKind, isDemo)} isNavLocked={isNavLocked} />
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
        {isNavLocked && !isNoLeagueAllowedPath ? null : isPublicLegal ? (
          <div className={LANDING_PAGE_CLASS}>
            {children}
            <SiteFooter />
          </div>
        ) : (
          children
        )}
      </main>

      {(showProfileSettings ||
        (isUserLoggedIn && !isDemo && !isInviteAuthScreen && profileSetupCompleted === false)) && (
        <ProfileSettingsModal
          onboarding={!showProfileSettings && profileSetupCompleted === false}
          section={profileSettings ?? 'profile'}
          onLogout={handleLogout}
          onClose={() => setProfileSettings(null)}
        />
      )}

      {/* Las páginas públicas (portada, contenido, legales) no son la app: sin su barra inferior. */}
      {!isPaperHeader && !isInviteAuthScreen && <MobileBottomNav />}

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

      {isUserLoggedIn && !pushPromptVisible && !passkeyPrompt.show && bottomPromptFree && (
        <AndroidUpdatePrompt />
      )}

      {showInstallBanner && !pushPromptVisible && (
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
