import React, { Suspense } from 'react';
import { lazyPage } from './services/chunkReload';
import {
  createBrowserRouter,
  Navigate,
  Route,
  RouterProvider,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { useLeagueRanking, useSession } from './context/leagueData';
import OldTournamentLink from './components/board/OldTournamentLink';
import { PlayerCards } from './components/PlayerCard';
import { useLeaguePredictions } from './hooks/useLeaguePredictions';
import { leaderPredictionId } from './utils/demoPrediction';
import AppToaster from './components/layout/AppToaster';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import PwaUpdater from './components/PwaUpdater';
import PushNavigation from './components/PushNavigation';
import ScrollOnNavigate from './components/ScrollOnNavigate';
import CookieConsent from './components/layout/CookieConsent';
import OfflineNotice from './components/layout/OfflineNotice';
import RouteHead from './components/layout/RouteHead';
import { RequireLeague } from './components/NoLeagueState';
import LeagueOnly from './components/league/LeagueOnly';
import { pokerRoutes, type PokerSection } from './components/poker/pokerRoutes';
import { CONTENT_PAGES } from './seo/pages';
import { PageSkeleton } from './components/Skeleton';
import AccountUnavailable from './components/AccountUnavailable';
import ConfirmDialog from './components/ConfirmDialog';
import LeaveGuard from './components/LeaveGuard';
import { useSessionHandoffPending } from './hooks/useSessionHandoffPending';
import { useRequestedGroup } from './hooks/useRequestedGroup';
import { freshVersionUrl } from './services/freshVersion';
import { hideSplash, isSplashVisible } from './services/splash';
import { DEMO, EMBED } from './demo/mode';
import { authBackground } from './components/landing/authOverlay';
import { trackRoutePath } from './context/leagueDataRoute';
import { connectDialogHistory } from './services/dialogHistory';

const Leaderboard = lazyPage(() => import('./pages/Leaderboard'));
const Home = lazyPage(() => import('./pages/Home'));
const PredictionViewer = lazyPage(() => import('./components/PredictionViewer'));
const Landing = lazyPage(() => import('./pages/Landing'));
const Radar = lazyPage(() => import('./pages/Radar'));
const Bracket = lazyPage(() => import('./pages/Bracket'));
const Stats = lazyPage(() => import('./pages/Stats'));
const Search = lazyPage(() => import('./pages/Search'));
const GroupsDashboard = lazyPage(() => import('./pages/GroupsDashboard'));
const CreateLeague = lazyPage(() => import('./pages/CreateLeague'));
const CreatePokerLeague = lazyPage(() => import('./pages/CreatePokerLeague'));
const PokerLeague = lazyPage(() => import('./pages/PokerLeague'));
const CreateTracker = lazyPage(() => import('./pages/CreateTracker'));
const CreateTournament = lazyPage(() => import('./pages/CreateTournament'));
const OrganizedTournament = lazyPage(() => import('./pages/OrganizedTournament'));
const BoardMatchPage = lazyPage(() => import('./pages/BoardMatchPage'));
const BoardHistory = lazyPage(() => import('./pages/BoardHistory'));
const BoardWatch = lazyPage(() => import('./pages/BoardWatch'));
const JoinRedirect = lazyPage(() => import('./components/JoinRedirect'));
const OfficialBracket = lazyPage(() => import('./pages/OfficialBracket'));
const LinkedInEntry = lazyPage(() => import('./pages/LinkedInEntry'));
const MatchdayPredictor = lazyPage(() => import('./pages/MatchdayPredictor'));
const LeagueStandings = lazyPage(() => import('./pages/LeagueStandings'));
const Legal = lazyPage(() => import('./pages/LegalPage'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'));
const AdminPanel = lazyPage(() => import('./pages/AdminPanel'));
const ActivateNotifications = lazyPage(() => import('./pages/ActivateNotifications'));
const Login = lazyPage(() => import('./pages/Login'));
const YearRecap = lazyPage(() => import('./pages/YearRecap'));
const ContentPage = lazyPage(() => import('./pages/ContentPage'));

function PokerLeagueRoute({ view }: { view: PokerSection }) {
  const switchingGroup = useRequestedGroup();
  if (switchingGroup) return <PageSkeleton />;
  return (
    <LeagueOnly kind="poker">
      {(leagueId) => <PokerLeague key={`${leagueId}:${view}`} leagueId={leagueId} view={view} />}
    </LeagueOnly>
  );
}

// Rutas que un visitante invitado (guest_mode) puede ver sin loguearse
const GUEST_ALLOWED_PATHS = [
  '/',
  '/demo',
  '/bracket',
  '/grupos',
  '/ranking',
  '/clasificacion',
  '/search',
  '/stats',
  '/radar',
  '/mis-ligas',
  '/tabla',
];

/**
 * Va dentro del Suspense de las rutas: solo se monta cuando la primera página ya ha cargado y se
 * pinta, y entonces retira la pantalla de arranque.
 */
const SplashDone = () => {
  React.useEffect(() => hideSplash(), []);
  return null;
};

/** Con la pantalla de arranque delante, el esqueleto genérico solo asomaría un instante. */
const RouteFallback = () => (isSplashVisible() ? null : <PageSkeleton />);

const RootPage = () => {
  const { isAuthenticated, userName } = useSession();
  const isAuthed = isAuthenticated && Boolean(userName);
  const handoffPending = useSessionHandoffPending();

  if (isAuthed) return <LeagueHome />;
  // Con sesión, la portada de visitante no se descarga ni asoma mientras llega el perfil.
  if (handoffPending) return <PageSkeleton />;
  if (isAuthenticated && !userName) return <AccountUnavailable />;

  return <Landing />;
};

/** Inicio de la liga activa; los avisos llegan con ?group= de su liga (p. ej. «Nuevo miembro»). */
const LeagueHome = () => {
  const switchingGroup = useRequestedGroup();
  if (switchingGroup) return <PageSkeleton />;
  return (
    <RequireLeague title="Inicio" what="los partidos y el ranking">
      <Home />
    </RequireLeague>
  );
};

const DemoPredictionPage = () => {
  const { leaderboardData, loadingLeaderboard } = useLeagueRanking();
  const participantsHashes = useLeaguePredictions();

  // La demo muestra en solo lectura la porra del primero de la liga pública; sin clasificación,
  // la primera que haya.
  const predictionId = leaderPredictionId(leaderboardData) ?? participantsHashes[0]?.key;

  // Mientras llega la clasificación no se enseña otra porra que luego cambie por la del líder.
  if (loadingLeaderboard) return <PageSkeleton />;

  if (!predictionId) {
    return (
      <section className="view-section block paper-panel album-sheet p-6">
        <h2>Mi Porra · Demo</h2>
        <p role="status">Todavía no hay porras en esta liga.</p>
      </section>
    );
  }

  return <PredictionViewer inline predictionId={predictionId} />;
};

/** /demo: dentro de la demo lleva al inicio; desde la aplicación real, la arranca recargando. */
const DemoPage = () => {
  React.useEffect(() => {
    if (!DEMO) window.location.replace('/demo' + window.location.search);
  }, []);

  return DEMO ? <Navigate to="/" replace /> : <PageSkeleton />;
};

const ProtectedRoute = ({
  children,
  guestAllowed = false,
}: {
  children: React.ReactNode;
  guestAllowed?: boolean;
}) => {
  const { isAuthenticated, userName, isDemoMode } = useSession();
  const isAuthed = isAuthenticated && Boolean(userName);
  const location = useLocation();

  // En demo, Mi Porra abre una porra real de la liga en modo de solo lectura.
  if (isDemoMode && location.pathname === '/prediction') {
    return <DemoPredictionPage />;
  }

  // Rutas públicas de lectura accesibles para cualquier visitante sin login
  if (guestAllowed || GUEST_ALLOWED_PATHS.includes(location.pathname)) {
    return children;
  }

  // Con sesión pero sin el nombre guardado en este dispositivo, se espera al perfil del servidor
  // antes de pedir que se inicie sesión.
  if (isAuthenticated && !userName) return <AccountUnavailable />;

  if (!isAuthed) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }
  return children;
};

/** Lo que va dentro del enrutador: avisos globales, la maqueta y las rutas. */
/** Los QR antiguos de los marcadores llevan a la invitación de la liga. */
function LegacyScoreboardJoin() {
  const { code = '' } = useParams();
  return <Navigate to={`/join/${encodeURIComponent(code)}`} replace />;
}

/** Página desconocida: puede ser de una versión más nueva que la guardada; si no lo es, al inicio. */
const UnknownPage = () => {
  const [url] = React.useState(() => freshVersionUrl());
  React.useEffect(() => {
    if (url) window.location.replace(url);
  }, [url]);
  return url ? <PageSkeleton /> : <Navigate to="/" replace />;
};

function AppShell() {
  // Acceso abierto encima de una página pública: las rutas pintan la de debajo y el acceso va aparte.
  const location = useLocation();
  const background = authBackground(location);
  return (
    <>
      {/* La demo del visor de la portada no instala service worker, ni avisa, ni pregunta por cookies. */}
      {!EMBED && <PwaUpdater />}
      {!EMBED && <PushNavigation />}
      <ScrollOnNavigate />
      <RouteHead />
      {!EMBED && <CookieConsent />}
      <ConfirmDialog />
      <LeaveGuard />
      {!EMBED && <OfflineNotice />}
      <PlayerCards>
        <Layout>
          <Suspense fallback={<RouteFallback />}>
            <SplashDone />
            <Routes location={background ?? location}>
              <Route path="/" element={<RootPage />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route path="/login" element={<Login />} />
              <Route path="/registro" element={<Login intent="signup" />} />
              <Route path="/join/:code" element={<JoinRedirect />} />
              <Route path="/t/:publicId" element={<OrganizedTournament publicView />} />
              <Route
                path="/torneos/nuevo"
                element={
                  <ProtectedRoute>
                    <CreateTournament />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/torneos/:id"
                element={
                  <ProtectedRoute>
                    <OrganizedTournament />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/activar-avisos"
                element={
                  <ProtectedRoute>
                    <ActivateNotifications />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/tester-android"
                element={
                  <ProtectedRoute>
                    <ActivateNotifications />
                  </ProtectedRoute>
                }
              />
              <Route path="/linkedin" element={<LinkedInEntry />} />
              <Route path="/privacidad" element={<Legal kind="privacy" />} />
              <Route path="/aviso-legal" element={<Legal kind="legal" />} />
              <Route path="/restablecer-contrasena" element={<ResetPassword />} />
              <Route
                path="/gestion-7k2q"
                element={
                  <ProtectedRoute>
                    <AdminPanel />
                  </ProtectedRoute>
                }
              />
              {CONTENT_PAGES.map((page) => (
                <Route key={page.path} path={page.path} element={<ContentPage page={page} />} />
              ))}

              {/* Rutas de lectura - accesibles en guest_mode */}
              <Route
                path="/radar"
                element={
                  <ProtectedRoute guestAllowed>
                    <RequireLeague title="Partidos" what="los partidos">
                      <Radar />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ranking"
                element={
                  <ProtectedRoute guestAllowed>
                    <Leaderboard />
                  </ProtectedRoute>
                }
              />
              {/* Alias antiguo: conserva enlaces y marcadores existentes. */}
              <Route path="/clasificacion" element={<Navigate to="/ranking" replace />} />
              <Route
                path="/grupos"
                element={
                  <RequireLeague title="Grupos" what="los grupos">
                    <Home defaultMode="groups" />
                  </RequireLeague>
                }
              />
              <Route
                path="/stats"
                element={
                  <ProtectedRoute guestAllowed>
                    <RequireLeague title="Estadísticas" what="las estadísticas">
                      <Stats />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/search"
                element={
                  <ProtectedRoute guestAllowed>
                    <RequireLeague title="Buscar" what="las predicciones">
                      <Search />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mis-ligas"
                element={
                  <ProtectedRoute guestAllowed>
                    <GroupsDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/crear-liga"
                element={
                  <ProtectedRoute>
                    <CreateLeague />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/marcador/nuevo"
                element={
                  <ProtectedRoute>
                    <CreateTracker />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/poker/nueva"
                element={
                  <ProtectedRoute>
                    <CreatePokerLeague />
                  </ProtectedRoute>
                }
              />
              {(Object.keys(pokerRoutes) as PokerSection[]).map((view) => {
                const { to, label } = pokerRoutes[view];
                return (
                  <Route
                    key={to}
                    path={to}
                    element={
                      <ProtectedRoute>
                        <RequireLeague title={label} what="la liga de póker">
                          <PokerLeagueRoute view={view} />
                        </RequireLeague>
                      </ProtectedRoute>
                    }
                  />
                );
              })}
              {/* Liga de juegos de mesa: la Mesa (partidas y torneos) y el histórico. */}
              {(
                [
                  ['/partida', 'Mesa', 'la mesa', BoardMatchPage],
                  ['/historico', 'Histórico', 'el histórico', BoardHistory],
                ] as const
              ).map(([path, title, what, Page]) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <ProtectedRoute>
                      <RequireLeague title={title} what={what}>
                        <LeagueOnly kind="scoreboard">
                          {(leagueId) => <Page leagueId={leagueId} />}
                        </LeagueOnly>
                      </RequireLeague>
                    </ProtectedRoute>
                  }
                />
              ))}
              {/* La antigua pestaña «Liga»: lo suyo está en Inicio, Nueva partida y Administrar. */}
              <Route path="/torneo" element={<OldTournamentLink />} />
              <Route path="/liga-juegos" element={<Navigate to="/" replace />} />
              {/* Una partida en directo, sin cuenta, con su enlace de solo lectura. */}
              <Route path="/ver/:token" element={<BoardWatch />} />
              {/* Enlaces y QR antiguos de los marcadores: la invitación es la de cualquier liga. */}
              <Route path="/marcador/unirse/:code" element={<LegacyScoreboardJoin />} />
              {/* Los ids de los marcadores antiguos ya no son los de sus ligas: se elige en Mis ligas. */}
              <Route path="/marcador/:id" element={<Navigate to="/mis-ligas" replace />} />
              <Route
                path="/bracket"
                element={
                  <RequireLeague title="Resultados" what="los resultados">
                    <OfficialBracket />
                  </RequireLeague>
                }
              />
              <Route
                path="/tabla"
                element={
                  <ProtectedRoute guestAllowed>
                    <RequireLeague title="Tabla" what="la tabla">
                      <LeagueStandings />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />

              {/* Rutas privadas - siempre requieren login real */}
              <Route
                path="/prediction"
                element={
                  <ProtectedRoute>
                    <RequireLeague title="Mi porra" what="las predicciones">
                      <Bracket />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/jornadas"
                element={
                  <ProtectedRoute>
                    <RequireLeague title="Mi porra" what="las predicciones">
                      <MatchdayPredictor />
                    </RequireLeague>
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<UnknownPage />} />
            </Routes>
          </Suspense>
          {background && (
            <Suspense fallback={null}>
              <Login overlay intent={location.pathname === '/registro' ? 'signup' : 'login'} />
            </Suspense>
          )}
        </Layout>
      </PlayerCards>
    </>
  );
}

// Enrutador de datos con una sola ruta comodín: las rutas siguen declaradas en `AppShell`, pero
// así `LeaveGuard` puede retener la navegación (`useBlocker`).
// El aviso de error es el de la app: sin él, el enrutador pondría el suyo, en inglés y sin salida.
const router = createBrowserRouter([
  {
    // El resumen del año ocupa toda la pantalla: sin cabecera, menú ni avisos de la app.
    path: '/resumen/:token',
    element: (
      <ErrorBoundary>
        <Suspense fallback={<RouteFallback />}>
          <YearRecap />
          <SplashDone />
        </Suspense>
      </ErrorBoundary>
    ),
  },
  {
    path: '*',
    element: (
      <ErrorBoundary>
        <AppShell />
      </ErrorBoundary>
    ),
  },
]);
// Qué pantallas usan los partidos y el ranking de la liga activa lo decide la dirección.
router.subscribe((state) => trackRoutePath(state.location.pathname));
connectDialogHistory(router);

function App() {
  return (
    <AppProvider>
      <AppToaster />
      <RouterProvider router={router} />
    </AppProvider>
  );
}

export default App;
