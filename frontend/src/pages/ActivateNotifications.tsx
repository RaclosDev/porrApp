import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { FormError } from '../components/Field';
import InvitationPeople from '../components/InvitationPeople';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import MatchWall from '../components/landing/MatchWall';
import { PUSH_CONFIG_QUERY_KEY } from '../components/layout/PushReminderPrompt';
import { useRecheckOnReturn } from '../hooks/useRecheckOnReturn';
import { ANDROID_PACKAGE, isAndroidApp } from '../services/androidApp';
import {
  fetchGroupInvitationPreview,
  fetchPushConfig,
  setPushPreferences,
  type PushConfig,
  type PushPreferences,
} from '../services/api';
import { FRESH_PREFIX } from '../services/freshVersion';
import { openAppNotificationSettings } from '../services/nativePush';
import {
  enablePush,
  needsIosInstall,
  notificationPermission,
  syncThisDevice,
} from '../services/push';
import { queryKeys } from '../services/queryKeys';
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

/** Abre esta misma pantalla, al día, en la app de Android; sin la app instalada, su ficha de Google Play. */
function openInApp(): void {
  const store = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
  window.location.assign(
    `intent://${window.location.host}${FRESH_PREFIX}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=${ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(store)};end`,
  );
}

/** La liga del enlace (`?liga=CÓDIGO`): se entra con un toque; si el código no vale, no se enseña nada. */
function LeagueOffer({ code }: { code: string }) {
  const { data: league } = useQuery({
    queryKey: queryKeys.invitation(code),
    queryFn: () => fetchGroupInvitationPreview(code),
    retry: false,
  });
  if (!league) return null;
  return (
    <section className="invite-card__head invite-offer" aria-labelledby="league-offer">
      <p className="invite-card__eyebrow">Y ya que estás, juega en</p>
      <h2 id="league-offer" className="fam-access__title">
        {league.name}
      </h2>
      <InvitationPeople members={league.invitationMembers ?? []} total={league.memberCount} />
      {/* Quien ya es de la liga entra directamente. */}
      <Link
        to={`/join/${code}`}
        state={{ accepted: true }}
        className="fam-access__btn fam-access__btn--primary"
      >
        Unirme a la liga
      </Link>
    </section>
  );
}

/**
 * /tester-android y /activar-avisos: adonde llevan los correos que piden activar los avisos. Un solo botón que pide el
 * permiso (el móvil exige que sea con un toque aquí), enciende todos los avisos y registra el dispositivo.
 * La de los testers lo dice y, con `?liga=CÓDIGO`, ofrece después entrar en esa liga.
 */
export default function ActivateNotifications() {
  const queryClient = useQueryClient();
  const tester = useLocation().pathname === '/tester-android';
  const [searchParams] = useSearchParams();
  const league = /^[a-z0-9]{6,12}$/i.exec(searchParams.get('liga') ?? '')?.[0].toUpperCase();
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
  /** El servidor ya tiene este dispositivo: con solo el permiso no llegaría ningún aviso. */
  const [registered, setRegistered] = useState(false);
  useRecheckOnReturn();

  const publicKey = config?.publicKey ?? null;
  const permission = notificationPermission();
  const inApp = isAndroidApp();
  const androidBrowser = !inApp && /Android/i.test(navigator.userAgent);
  const blocked = permission === 'denied';
  // Los avisos de los testers solo llegan a la app: en el ordenador o en un iPhone no sirve activarlos.
  const wrongDevice = tester && !inApp && !androidBrowser;
  const allowed =
    !wrongDevice && permission === 'granted' && ALL_KEYS.every((key) => config?.[key]);
  const active = allowed && registered;
  const registering = allowed && !registered && !busy && !error;

  // Con el permiso ya dado (o al volver de darlo), este móvil queda registrado sin tocar nada más.
  useEffect(() => {
    if (!registering || !publicKey) return;
    syncThisDevice(publicKey).then(
      (done) =>
        done
          ? setRegistered(true)
          : setError('El móvil aún no está listo para recibir avisos. Vuelve a intentarlo.'),
      (cause: unknown) => setError(errorMessage(cause, 'No se pudieron activar los avisos')),
    );
  }, [registering, publicKey]);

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
      else if (await enablePush(publicKey, { wait: true })) {
        await saved;
        setRegistered(true);
      } else setError('Sin permiso no podemos avisarte. Actívalo en los ajustes del navegador.');
      await saved;
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudieron activar los avisos'));
    } finally {
      setBusy(false);
    }
  };

  const hint = active
    ? 'Ya está: te avisaremos en este dispositivo.'
    : wrongDevice
      ? 'Abre este enlace en tu móvil Android.'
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
              : tester
                ? 'Te recordaremos entrar un momento cada día.'
                : 'Un toque y listo.';
  const canActivate =
    !active &&
    !wrongDevice &&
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
                  {tester && <p className="invite-card__eyebrow">Tester de Android</p>}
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
                    disabled={busy || registering}
                    onClick={() => void activate()}
                  >
                    {blocked
                      ? 'Abrir los ajustes'
                      : busy || registering
                        ? 'Activando…'
                        : error
                          ? 'Reintentar'
                          : 'Activar avisos'}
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
                {active && league && <LeagueOffer code={league} />}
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
