import './demo/boot';
import { EMBED } from './demo/mode';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './utils/theme';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';

import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './services/queryClient';
import { initSession } from './services/api';
import { planWarmUp } from './services/warmUpPlan';
import { installErrorReporting } from './services/errorReporting';
import { installChunkReload } from './services/chunkReload';
import { initInstallPrompt } from './services/installPrompt';
import { initAnalytics } from './services/analytics';
import { installUmamiPrivacy } from './services/umamiPrivacy';
import { initWebVitals } from './services/webVitals';
import { installSlidingTabs } from './services/slidingTabs';
import { hideSplash, SPLASH_FAILSAFE_MS } from './services/splash';
import toast from 'react-hot-toast';
import {
  ANDROID_NOTIFICATION_STEPS,
  rememberAndroidApp,
  takeNotificationSettingsFallback,
} from './services/androidApp';
import { initAndroidGoogleSignIn } from './services/androidGoogleSignIn';
import { captureNativePushLaunch, installNativePushRecheck } from './services/nativePush';
import { preventIOSFocusZoom } from './services/iosNoFocusZoom';
import { installDoubleTapGuard } from './utils/ignoreDoubleTap';

// Antes de que Umami cuente la primera visita: las invitaciones no salen de la app.
installUmamiPrivacy();
// Al tocar un campo en el iPhone sale el teclado y ya está: sin el zoom de Safari.
preventIOSFocusZoom();
// Antes que nadie: el segundo toque de uno doble no pulsa lo que acaba de aparecer bajo el dedo.
installDoubleTapGuard();

// Antes de pintar: los botones de pago se ocultan dentro de la app de Google Play.
rememberAndroidApp();
// La app de Android (versión 11+) cuenta en la URL cómo están sus avisos: se guarda y se quita.
const nativePushReturn = captureNativePushLaunch();
installNativePushRecheck();
// Con el permiso dado, `PushReminderPrompt` lo dice cuando el móvil queda registrado.
if (nativePushReturn === 'no') {
  toast(`Sin permiso no podemos avisarte. ${ANDROID_NOTIFICATION_STEPS}`, { duration: 8000 });
}
// Antes de nada: el token de Google que devuelve la app sale de la URL y del historial.
initAndroidGoogleSignIn();
// Versiones de la app sin la pantalla que abre los ajustes de notificaciones: se explica a mano.
const explainNotificationSettings = () => {
  if (takeNotificationSettingsFallback()) toast(ANDROID_NOTIFICATION_STEPS, { duration: 8000 });
};
explainNotificationSettings();
window.addEventListener('hashchange', explainNotificationSettings);
// Antes de pintar: las consultas del primer render esperan a tener el access token.
initSession();
// Con la sesión en marcha: el código y los datos de la pantalla de la dirección ya pueden pedirse.
const warmUp = planWarmUp(window.location);
if (warmUp)
  void import('./services/screenWarmup').then((module) => module.runWarmUp(warmUp, queryClient));
installErrorReporting();
// Aparte: no hace falta para pintar. Al llegar mira también lo que ya hubiera fallado.
void import('./services/autoRecover')
  .then((module) => module.startAutoRecover(queryClient))
  .catch(() => undefined);
void import('./utils/invalidNotice')
  .then((module) => module.installInvalidNotice())
  .catch(() => undefined);
installChunkReload();
initInstallPrompt();
// La demo incrustada en la portada no cuenta visitas: ya las cuenta la portada.
if (!EMBED) initAnalytics();
// Tiempos de carga de visitas reales (a Umami, sin la demo); la biblioteca se carga con la página ya lista.
initWebVitals();

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}

installSlidingTabs();

// La app retira la pantalla de arranque al pintar la primera pantalla; esto es solo por si no llega.
setTimeout(hideSplash, SPLASH_FAILSAFE_MS);
