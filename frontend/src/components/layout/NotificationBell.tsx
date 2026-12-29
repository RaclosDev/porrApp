import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  fetchPushConfig,
  fetchRecentPushNotifications,
  setPushPreferences,
  type PushConfig,
} from '../../services/api';
import { bellAction, enablePush, notificationPermission } from '../../services/push';
import { ANDROID_NOTIFICATION_STEPS, isAndroidApp } from '../../services/androidApp';
import { nativePushActive, openAppNotificationSettings } from '../../services/nativePush';
import { useRecheckOnReturn } from '../../hooks/useRecheckOnReturn';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';
import { PUSH_CONFIG_QUERY_KEY } from './PushReminderPrompt';
import { lazyPage } from '../../services/chunkReload';

const InstallGuide = lazyPage(() => import('./InstallGuide'));

const LABELS = {
  recent: 'Últimos avisos',
  enable: 'Activar avisos',
  'install-first': 'Activar avisos',
  blocked: 'Avisos bloqueados',
} as const;

const relativeTime = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

function timeAgo(iso: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return relativeTime.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relativeTime.format(hours, 'hour');
  return relativeTime.format(Math.round(hours / 24), 'day');
}

/** Solo rutas de la propia app: el enlace lo genera el servidor, pero nunca se sigue hacia fuera. */
const isAppPath = (url: string | null): url is string =>
  Boolean(url && url.startsWith('/') && !url.startsWith('//'));

/**
 * Campana de la cabecera. Sin avisos activados en este dispositivo, pulsarla los activa (en iPhone,
 * antes explica cómo instalar la app); con ellos activados, muestra los 3 últimos que le llegaron.
 */
export default function NotificationBell({ onOpenSettings }: { onOpenSettings: () => void }) {
  const queryClient = useQueryClient();
  const { data: config } = useQuery({
    queryKey: PUSH_CONFIG_QUERY_KEY,
    queryFn: fetchPushConfig,
    staleTime: 60_000,
    retry: 2,
  });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);
  // El permiso del navegador no avisa cuando cambia: se vuelve a leer tras pedirlo.
  const [, setPermissionVersion] = useState(0);
  // Y al volver a la app, por si se ha activado en los ajustes del móvil.
  useRecheckOnReturn();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const recent = useQuery({
    queryKey: queryKeys.recentPushNotifications(),
    queryFn: fetchRecentPushNotifications,
    enabled: open,
    staleTime: 0,
  });

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const publicKey = config?.publicKey;
  if (!config || !publicKey) return null;
  const accountEnabled =
    config.remindersEnabled ||
    config.memberJoinedEnabled ||
    config.matchdayFinishedEnabled ||
    config.pokerEnabled ||
    config.boardGamesEnabled;
  const action = bellAction(accountEnabled);
  if (!action) return null;

  const saveAll = async () => {
    if (accountEnabled) return;
    const all = {
      remindersEnabled: true,
      memberJoinedEnabled: true,
      matchdayFinishedEnabled: true,
      pokerEnabled: true,
      boardGamesEnabled: true,
    };
    await setPushPreferences(all);
    queryClient.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, { ...config, ...all });
  };
  /** En la app, dar el permiso vuelve a cargar la página: se guarda antes. @return si se ha guardado */
  const saveBeforeLeaving = () =>
    saveAll().then(
      () => true,
      (err: unknown) => {
        toast.error(errorMessage(err, 'No se pudieron activar los avisos'));
        return false;
      },
    );

  const activate = async () => {
    setBusy(true);
    try {
      const saved = nativePushActive() ? saveBeforeLeaving() : null;
      const granted = await enablePush(publicKey);
      setPermissionVersion((version) => version + 1);
      if (!granted) {
        toast(
          isAndroidApp() && notificationPermission() === 'denied'
            ? `Sin permiso no podemos avisarte. ${ANDROID_NOTIFICATION_STEPS}`
            : 'Sin permiso no podemos avisarte. Puedes darlo en los ajustes del navegador.',
        );
        return;
      }
      if (!saved) await saveAll();
      else if (!(await saved)) return;
      toast.success(
        'Avisos activados: te avisaremos una hora antes de que cierre cada partido sin tu predicción.',
      );
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudieron activar los avisos'));
    } finally {
      setBusy(false);
    }
  };

  const handleClick = () => {
    if (action === 'recent') setOpen((value) => !value);
    else if (action === 'install-first') setShowIosSteps(true);
    // En la app de Android se activan en los ajustes del móvil: se abren directamente.
    else if (action === 'blocked' && isAndroidApp()) {
      void saveBeforeLeaving();
      openAppNotificationSettings();
    } else if (action === 'blocked')
      toast('Las notificaciones están bloqueadas en este navegador: actívalas en sus ajustes.');
    else void activate();
  };

  const Icon = action === 'recent' ? Bell : action === 'blocked' ? BellOff : BellPlus;

  return (
    <>
      <button
        ref={buttonRef}
        id="btn-notifications"
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="glass-btn header-icon-btn"
        title={LABELS[action]}
        aria-label={LABELS[action]}
        aria-haspopup={action === 'recent' || action === 'install-first' ? 'dialog' : undefined}
        aria-expanded={action === 'recent' ? open : undefined}
        aria-controls={action === 'recent' && open ? panelId : undefined}
      >
        <span key={action} className="icon-swap inline-flex">
          <Icon size={20} aria-hidden="true" />
        </span>
      </button>

      {open && action === 'recent' && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-labelledby={`${panelId}-title`}
          className="notif-panel absolute top-full right-0 z-[100] mt-2.5 flex w-[min(340px,calc(100vw-24px))] flex-col"
        >
          <h2 id={`${panelId}-title`} className="notif-panel-title">
            Últimos avisos
          </h2>
          {recent.isPending ? (
            <p className="notif-panel-empty">Cargando…</p>
          ) : recent.isError ? (
            <p className="notif-panel-empty">No se pudieron cargar los avisos.</p>
          ) : recent.data.length === 0 ? (
            <p className="notif-panel-empty">
              Aún no te ha llegado ningún aviso. Te avisaremos una hora antes de que cierre un
              partido sin tu predicción.
            </p>
          ) : (
            <ul className="notif-panel-list">
              {recent.data.map((notification) => {
                const content = (
                  <>
                    <span className="notif-row-icon" aria-hidden="true">
                      <Bell size={16} strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] leading-snug font-semibold text-main">
                        {notification.title}
                      </span>
                      <span className="block text-[13px] leading-snug text-muted">
                        {notification.body}
                      </span>
                      <time
                        dateTime={notification.sentAt}
                        className="mt-1 block text-[12px] text-muted tabular-nums"
                      >
                        {timeAgo(notification.sentAt)}
                      </time>
                    </span>
                  </>
                );
                return (
                  <li key={`${notification.sentAt}-${notification.title}`}>
                    {isAppPath(notification.url) ? (
                      <Link
                        to={notification.url}
                        onClick={() => setOpen(false)}
                        className="notif-row is-link"
                      >
                        {content}
                      </Link>
                    ) : (
                      <div className="notif-row">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
            className="notif-panel-footer"
          >
            Ajustes de avisos
          </button>
        </div>
      )}

      {showIosSteps && (
        <Suspense fallback={null}>
          <InstallGuide
            onClose={() => setShowIosSteps(false)}
            reason="En iPhone y iPad los avisos solo llegan con porrApp instalada. Instálala, ábrela desde su icono y pulsa la campana para activarlos."
          />
        </Suspense>
      )}
    </>
  );
}
