import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { FormError } from '../components/Field';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import MatchWall from '../components/landing/MatchWall';
import { PUSH_CONFIG_QUERY_KEY } from '../components/layout/PushReminderPrompt';
import { useRecheckOnReturn } from '../hooks/useRecheckOnReturn';
import { ANDROID_PACKAGE, isAndroidApp } from '../services/androidApp';
import {
  fetchPushConfig,
  setPushPreferences,
  type PushConfig,
  type PushPreferences,
} from '../services/api';
import { openAppNotificationSettings } from '../services/nativePush';
import {
  enablePush,
  needsIosInstall,
  notificationPermission,
  syncThisDevice,
} from '../services/push';
import { errorMessage } from '../utils/errors';

/** Lo que enciende el botón: todos los avisos de la cuenta. Cada uno se quita después en «Avisos». */
const ALL_ON = {
  remindersEnabled: true,
  memberJoinedEnabled: true,
  matchdayFinishedEnabled: true,
  pokerEnabled: true,
  boardGamesEnabled: true,
} satisfies Required<PushPreferences>;
const ALL_KEYS = Object.keys(ALL_ON) as (keyof PushPreferences)[];

/** Abre esta misma pantalla en la app de Android; sin la app instalada, su ficha de Google Play. */
function openInApp(): void {
  const store = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
  window.location.assign(
    `intent://${window.location.host}/activar-avisos#Intent;scheme=https;package=${ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(store)};end`,
  );
}

/**
 * /activar-avisos: adonde llevan los correos que piden activar los avisos. Un solo botón que pide el
 * permiso (el móvil exige que sea con un toque aquí), enciende todos los avisos y registra el dispositivo.
 */
export default function ActivateNotifications() {
  const queryClient = useQueryClient();
  const {
    data: config,
    isPending,
    refetch,
  } = useQuery({
    queryKey: PUSH_CONFIG_QUERY_KEY,
    queryFn: fetchPushConfig,
    staleTime: 60_000,
    retry: 2,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useRecheckOnReturn();

  const publicKey = config?.publicKey ?? null;
  const permission = notificationPermission();
  const inApp = isAndroidApp();
  const androidBrowser = !inApp && /Android/i.test(navigator.userAgent);
  const blocked = permission === 'denied';
  const active = permission === 'granted' && ALL_KEYS.every((key) => config?.[key]);

  // Con el permiso ya dado (o al volver de darlo), este móvil queda registrado sin tocar nada más.
  const synced = useRef(false);
  useEffect(() => {
    if (!active || !publicKey || synced.current) return;
    synced.current = true;
    void syncThisDevice(publicKey).catch(() => {
      synced.current = false;
    });
  }, [active, publicKey]);

  const activate = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError('');
    // Antes de pedir el permiso: en la app, contestarlo vuelve a cargar esta página.
    const saved = setPushPreferences(ALL_ON).then(() =>
      queryClient.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (current) =>
        current ? { ...current, ...ALL_ON } : current,
      ),
    );
    saved.catch(() => undefined);
    try {
      if (blocked && inApp) openAppNotificationSettings();
      else if (!(await enablePush(publicKey)))
        setError('Sin permiso no podemos avisarte. Actívalo en los ajustes del navegador.');
      await saved;
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudieron activar los avisos'));
    } finally {
      setBusy(false);
    }
  };

  const hint = active
    ? 'Ya está: te avisaremos en este dispositivo.'
    : needsIosInstall()
      ? 'En iPhone, añade antes PorrApp a la pantalla de inicio y ábrela desde su icono.'
      : androidBrowser
        ? 'Ábrela en la app de PorrApp para recibirlos en el móvil.'
        : permission === 'unsupported'
          ? 'Este navegador no admite avisos.'
          : blocked
            ? inApp
              ? 'Están apagados en los ajustes del móvil.'
              : 'Están bloqueados en los ajustes de este navegador.'
            : 'Un toque y listo.';
  const canActivate =
    !active &&
    !androidBrowser &&
    !needsIosInstall() &&
    permission !== 'unsupported' &&
    (!blocked || inApp);

  return (
    <div className="landing-page fam">
      <div className="fam-hero landing-muro landing-muro--auth">
        <MatchWall />
        <div className="fam-auth">
          <section className="fam-access">
            {isPending ? (
              <PaperLoading label="Cargando avisos" embedded />
            ) : !publicKey ? (
              <LoadError message="No se pudieron cargar los avisos." onRetry={refetch} />
            ) : (
              <>
                <header className="invite-card__head">
                  <Bell size={56} strokeWidth={1.5} aria-hidden="true" className="mb-4" />
                  <h1 className="fam-access__title invite-card__title">
                    {active ? 'Avisos activados' : 'Activa los avisos'}
                  </h1>
                  <p className="invite-card__game" role="status">
                    {hint}
                  </p>
                </header>
                {canActivate && (
                  <button
                    type="button"
                    className="fam-access__btn fam-access__btn--primary"
                    disabled={busy}
                    onClick={() => void activate()}
                  >
                    {blocked ? 'Abrir los ajustes' : busy ? 'Activando…' : 'Activar avisos'}
                  </button>
                )}
                {!active && androidBrowser && (
                  <button
                    type="button"
                    className="fam-access__btn fam-access__btn--primary"
                    onClick={openInApp}
                  >
                    Abrir en la app
                  </button>
                )}
                {error && <FormError>{error}</FormError>}
              </>
            )}
          </section>
          <Link to="/" className="fam-access__btn fam-access-demo">
            {active ? 'Ir al inicio' : 'Ahora no'}
          </Link>
        </div>
      </div>
    </div>
  );
}
