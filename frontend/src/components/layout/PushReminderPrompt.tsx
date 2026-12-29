import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { fetchPushConfig } from '../../services/api';
import {
  enablePush,
  needsIosInstall,
  notificationPermission,
  syncThisDevice,
} from '../../services/push';
import { errorMessage } from '../../utils/errors';
import { isAndroidApp } from '../../services/androidApp';
import {
  isNativeActivationPending,
  NATIVE_PUSH_CHANGED,
  nativePushActive,
  openAppNotificationSettings,
  settleNativeActivation,
} from '../../services/nativePush';
import {
  pushPromptDue,
  rememberPushPrompt,
  reportPushDeviceState,
} from '../../services/pushPrompt';

export const PUSH_CONFIG_QUERY_KEY = ['push-config'] as const;

/** Al volver de activar los avisos en la app, dice una vez si el móvil ha quedado registrado. */
function reportActivation(registered: boolean): void {
  if (!isNativeActivationPending()) return;
  settleNativeActivation();
  // Estas dos pantallas ya lo dicen ellas.
  if (/^\/(activar-avisos|tester-android)\/?$/.test(window.location.pathname)) return;
  if (registered) toast.success('Avisos activados en este móvil.');
  else toast.error('El móvil no ha quedado registrado. Inténtalo otra vez en Cuenta → Avisos.');
}

/**
 * Recordatorios de predicción: los avisos vienen activados en la cuenta, pero el navegador exige
 * que el usuario dé permiso. Este aviso lo pide y, con el permiso ya dado, mantiene registrado el
 * dispositivo sin preguntar nada.
 *
 * En la app de Google Play no hay tarjeta previa: al entrar se abre directamente el diálogo de
 * permiso de Android, como en cualquier app nativa. Si el móvil no llega a mostrarlo, queda la
 * tarjeta para pedirlo con un toque. Con los avisos nativos (versión 11+) el diálogo lo muestra la
 * propia app al abrirla la primera vez, y la tarjeta solo sale si sigue sin contestar.
 */
export default function PushReminderPrompt({
  canPrompt,
  userId,
  onVisibilityChange,
}: {
  canPrompt: boolean;
  userId: string;
  onVisibilityChange?: (visible: boolean) => void;
}) {
  const { data: config } = useQuery({
    queryKey: PUSH_CONFIG_QUERY_KEY,
    queryFn: fetchPushConfig,
    staleTime: 60_000,
    retry: 2,
  });
  const [dismissed, setDismissed] = useState(() => !pushPromptDue(userId));
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState(notificationPermission);
  const recorded = useRef(false);
  const [askedDirectly, setAskedDirectly] = useState(false);

  const publicKey = config?.publicKey ?? null;
  const enabled = Boolean(
    publicKey &&
    (config?.remindersEnabled ||
      config?.memberJoinedEnabled ||
      config?.matchdayFinishedEnabled ||
      config?.pokerEnabled ||
      config?.boardGamesEnabled),
  );
  const installRequired = needsIosInstall();
  const askDirectly =
    isAndroidApp() && !nativePushActive() && !installRequired && permission === 'default';
  const visible = Boolean(
    canPrompt &&
    publicKey &&
    !dismissed &&
    (installRequired || permission === 'default' || permission === 'denied'),
  );

  useEffect(() => {
    onVisibilityChange?.(visible);
    return () => onVisibilityChange?.(false);
  }, [visible, onVisibilityChange]);

  useEffect(() => {
    if (!visible || recorded.current) return;
    recorded.current = true;
    rememberPushPrompt(userId);
    void reportPushDeviceState(true).catch(() => {});
  }, [visible, userId]);

  // App de Android: el diálogo del sistema, sin la tarjeta.
  useEffect(() => {
    if (!visible || !askDirectly || askedDirectly || !publicKey) return;
    setAskedDirectly(true);
    setBusy(true);
    void enablePush(publicKey)
      .then((ok) => {
        const current = notificationPermission();
        setPermission(current);
        if (ok) toast.success('Avisos activados. Puedes elegir cuáles recibir en Cuenta → Avisos.');
        // Si ha contestado (sí o no), no se insiste; si el diálogo no ha salido, queda la tarjeta.
        if (current !== 'default') setDismissed(true);
      })
      .catch(() => {
        // Queda la tarjeta para intentarlo con un toque.
      })
      .finally(() => {
        void reportPushDeviceState().catch(() => {});
        setBusy(false);
      });
  }, [visible, askDirectly, askedDirectly, publicKey]);

  useEffect(() => {
    let lastReport = 0;
    let lastPermission = '';
    const observe = () => {
      const current = notificationPermission();
      setPermission(current);
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      if (lastPermission === current && Date.now() - lastReport < 300_000) return;
      lastReport = Date.now();
      lastPermission = current;
      void reportPushDeviceState().catch(() => {
        lastPermission = '';
      });
    };
    observe();
    window.addEventListener(NATIVE_PUSH_CHANGED, observe);
    window.addEventListener('focus', observe);
    window.addEventListener('online', observe);
    document.addEventListener('visibilitychange', observe);
    return () => {
      window.removeEventListener(NATIVE_PUSH_CHANGED, observe);
      window.removeEventListener('focus', observe);
      window.removeEventListener('online', observe);
      document.removeEventListener('visibilitychange', observe);
    };
  }, []);
  useEffect(() => {
    if (!publicKey || (!enabled && !isNativeActivationPending())) return;
    let disposed = false;
    let inFlight = false;
    let lastSuccess: number | null = null;
    let retryDelay = 30_000;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const sync = async () => {
      const currentPermission = notificationPermission();
      setPermission(currentPermission);
      if (
        disposed ||
        inFlight ||
        document.visibilityState === 'hidden' ||
        !navigator.onLine ||
        needsIosInstall() ||
        currentPermission !== 'granted' ||
        (lastSuccess !== null && Date.now() - lastSuccess < 300_000)
      )
        return;

      clearTimeout(retryTimer);
      inFlight = true;
      try {
        // Sin registrar (la app aún no tiene su token) se vuelve a probar al volver a ella.
        const registered = await syncThisDevice(publicKey);
        if (registered) lastSuccess = Date.now();
        retryDelay = 30_000;
        reportActivation(registered);
      } catch {
        reportActivation(false);
        // Una caída de red no debe dejar el dispositivo sin registrar toda la sesión.
        if (!disposed) {
          retryTimer = setTimeout(() => void sync(), retryDelay);
          retryDelay = Math.min(retryDelay * 2, 300_000);
        }
      } finally {
        inFlight = false;
      }
    };
    const resume = () => void sync();
    resume();
    window.addEventListener('online', resume);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', resume);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, publicKey]);

  if (!visible || !publicKey) return null;
  // Mientras Android muestra su diálogo no se pinta nada encima.
  if (askDirectly && (!askedDirectly || busy)) return null;
  const androidBlocked = permission === 'denied' && isAndroidApp();

  const dismiss = () => {
    setDismissed(true);
  };

  const activate = async () => {
    setBusy(true);
    try {
      const ok = await enablePush(publicKey);
      setPermission(notificationPermission());
      if (ok)
        toast.success('Permiso activado. Puedes elegir qué avisos recibir en Cuenta → Avisos.');
      else toast('Sin permiso no podemos avisarte. Puedes darlo en los ajustes del navegador.');
      setDismissed(true);
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudieron activar los avisos'));
    } finally {
      void reportPushDeviceState().catch(() => {});
      setBusy(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Notificaciones de PorrApp"
      className="paper-panel album-sheet fixed bottom-[calc(34px_+_3.5rem_+_env(safe-area-inset-bottom,_0px))] md:bottom-5 left-1/2 z-[999998] flex w-[90%] max-w-[350px] -translate-x-1/2 flex-col items-center gap-2.5 rounded-[4px] border border-[var(--ink)] px-5 py-[15px] shadow-[4px_4px_0_rgba(0,0,0,0.2)]"
    >
      <p className="m-0 text-center font-bold text-main">
        {installRequired
          ? 'Recibe los avisos de PorrApp en tu iPhone o iPad'
          : androidBlocked
            ? 'Las notificaciones de PorrApp están desactivadas'
            : permission === 'denied'
              ? 'Tienes las notificaciones bloqueadas en este dispositivo'
              : 'Activa las notificaciones de PorrApp'}
      </p>
      <p className="m-0 text-center text-sm text-main">
        {installRequired
          ? 'Abre PorrApp en Safari, pulsa Compartir → Añadir a pantalla de inicio y abre la app desde su icono para activar los avisos.'
          : androidBlocked
            ? 'Actívalas en los ajustes del móvil para que te avisemos de resultados y predicciones pendientes.'
            : permission === 'denied'
              ? 'Permite las notificaciones en los ajustes del navegador o, si usas la app instalada en iPhone, en Ajustes → Notificaciones → PorrApp. Al volver comprobaremos el permiso.'
              : 'Podremos avisarte de nuevos miembros, resultados y predicciones pendientes. Tú eliges qué recibir en Cuenta → Avisos.'}
      </p>
      <div className="mt-[5px] flex gap-2.5">
        {!installRequired && permission === 'default' && (
          <button
            type="button"
            onClick={activate}
            disabled={busy}
            className="glass-btn primary-btn px-[15px] py-2 font-bold text-main"
          >
            {busy ? 'Activando…' : 'Activar avisos'}
          </button>
        )}
        {androidBlocked && (
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              openAppNotificationSettings();
            }}
            className="glass-btn primary-btn px-[15px] py-2 font-bold text-main"
          >
            Abrir ajustes
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          className="glass-btn px-[15px] py-2"
        >
          Recordármelo en una semana
        </button>
      </div>
    </div>
  );
}
