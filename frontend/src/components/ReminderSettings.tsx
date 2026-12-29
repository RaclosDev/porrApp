import { useRef, useState, type ReactNode, type Ref } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchPushConfig,
  setPushPreferences,
  type PushConfig,
  type PushPreferences,
} from '../services/api';
import { enablePush, needsIosInstall, notificationPermission, testPush } from '../services/push';
import { isAndroidApp } from '../services/androidApp';
import { nativePushActive, openAppNotificationSettings } from '../services/nativePush';
import { useRecheckOnReturn } from '../hooks/useRecheckOnReturn';
import { PUSH_CONFIG_QUERY_KEY } from './layout/PushReminderPrompt';
import { errorMessage } from '../utils/errors';
import LoadError from './LoadError';

/**
 * Preferencias de avisos: recordatorio una hora antes del cierre de cada partido sin predicción,
 * aviso cuando alguien se une a una de tus ligas, aviso al terminar una jornada, y los avisos de las
 * ligas de póker y de juegos de mesa, cada uno con su casilla. La sección sale
 * siempre, para que «Avisos» del menú de cuenta tenga adónde llevar: sin claves de push en el
 * servidor, dice que no están disponibles.
 */
/** Cada aviso que el usuario puede encender o apagar, en el orden en que se pintan. */
const PREFERENCES: { key: keyof PushPreferences; label: string }[] = [
  { key: 'remindersEnabled', label: 'Recordarme las predicciones pendientes' },
  { key: 'memberJoinedEnabled', label: 'Avisarme cuando alguien se una a mis ligas' },
  { key: 'matchdayFinishedEnabled', label: 'Avisarme cuando termine una jornada, con el ranking' },
  { key: 'pokerEnabled', label: 'Avisarme de los torneos y del reloj de mis ligas de póker' },
  {
    key: 'boardGamesEnabled',
    label: 'Avisarme cuando empiece un día de juego en mis ligas de juegos de mesa',
  },
];

export default function ReminderSettings({ sectionRef }: { sectionRef?: Ref<HTMLElement> }) {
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
  const [saving, setSaving] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState<string | null>(null);
  // Lo último que se ha pulsado en cada casilla, que es lo que se guarda, y el guardado en curso.
  const wanted = useRef<Partial<PushPreferences>>({});
  /** Lo que tiene el servidor en las casillas tocadas: a eso se vuelve si no se puede guardar. */
  const stored = useRef<Partial<PushPreferences>>({});
  const saves = useRef(new Map<keyof PushPreferences, Promise<void>>());
  // El permiso no avisa cuando cambia: se vuelve a leer tras pedirlo y al volver de los ajustes.
  const [, setPermissionVersion] = useState(0);
  useRecheckOnReturn();
  const frame = (content: ReactNode) => (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className="flex flex-col gap-2 outline-none"
      aria-labelledby="reminder-settings-title"
    >
      <h3 id="reminder-settings-title" className="m-0 text-[0.9375rem] font-bold text-main">
        Avisos
      </h3>
      {content}
    </section>
  );
  if (isPending) return frame(null);
  if (!config) {
    return frame(<LoadError message="No se pudieron cargar los avisos." onRetry={refetch} />);
  }
  if (!config.publicKey) {
    return frame(
      <span className="text-[0.75rem] text-muted">
        Los avisos no están disponibles ahora mismo.
      </span>,
    );
  }
  const publicKey = config.publicKey;

  const permission = notificationPermission();
  // En la app de Android, con las notificaciones desactivadas, se activan en los ajustes del móvil.
  const androidBlocked = permission === 'denied' && isAndroidApp();
  // Sin ningún dispositivo que reciba avisos, el servidor manda ese recordatorio por correo.
  const byEmail = config.remindersEnabled
    ? ' Mientras no te lleguen a ningún dispositivo, el recordatorio de predicción va a tu correo.'
    : '';
  const hint = needsIosInstall()
    ? 'En iPhone y iPad llegan solo con porrApp añadida a la pantalla de inicio.' + byEmail
    : androidBlocked
      ? 'Las notificaciones de PorrApp están desactivadas en este móvil.' + byEmail
      : permission === 'denied'
        ? 'Las notificaciones están bloqueadas en este navegador: actívalas en sus ajustes.' +
          byEmail
        : permission === 'unsupported'
          ? 'Este navegador no admite notificaciones.' + byEmail
          : 'Te avisamos antes de que cierre un partido sin tu predicción, cuando alguien entra en tus ligas, cuando termina una jornada y cuando hay torneo de póker o día de juego en tus ligas.' +
            (isAndroidApp()
              ? ' El aviso diario de la app se quita con las predicciones pendientes.'
              : '');

  const setValue = (key: keyof PushPreferences, value: boolean) => {
    wanted.current[key] = value;
    queryClient.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (current) =>
      current ? { ...current, [key]: value } : current,
    );
  };

  /** Guarda la casilla como esté al enviarla. De una en una: dos a la vez podrían llegar al revés. */
  const save = (key: keyof PushPreferences): Promise<void> => {
    const send = async () => {
      const value = Boolean(wanted.current[key]);
      try {
        await setPushPreferences({ [key]: value });
        stored.current[key] = value;
      } catch (err) {
        if (wanted.current[key] === value) setValue(key, stored.current[key] ?? !value);
        toast.error(errorMessage(err, 'No se pudo guardar la preferencia'));
      }
    };
    const previous = saves.current.get(key);
    const current = (previous ? previous.then(send) : send()).finally(() => {
      if (saves.current.get(key) === current) saves.current.delete(key);
    });
    saves.current.set(key, current);
    return current;
  };

  const toggle = async (key: keyof PushPreferences, enabled: boolean) => {
    setDeviceMessage(null);
    stored.current[key] ??= !enabled;
    // Optimista (O1): la casilla cambia al momento y vuelve atrás si algo falla.
    setValue(key, enabled);
    // El recordatorio también va por correo: vale sin avisos en este dispositivo. Y en la app, dar el
    // permiso vuelve a cargar la página: se guarda antes de pedirlo.
    if (enabled && (key === 'remindersEnabled' || androidBlocked || nativePushActive())) {
      const saved = save(key);
      if (androidBlocked) openAppNotificationSettings();
      else if (permission === 'default' || permission === 'granted') {
        try {
          await enablePush(publicKey);
        } catch (err) {
          toast.error(errorMessage(err, 'No se pudieron activar los avisos'));
        }
        setPermissionVersion((version) => version + 1);
      }
      await saved;
      return;
    }
    if (enabled) {
      try {
        if (!(await enablePush(publicKey))) {
          setValue(key, false);
          toast('Para recibir avisos en este dispositivo, permite las notificaciones.');
          return;
        }
      } catch (err) {
        setValue(key, false);
        toast.error(errorMessage(err, 'No se pudo guardar la preferencia'));
        return;
      }
    }
    // Mientras se registraba el dispositivo ha podido apagarse: se guarda lo que diga la casilla ahora.
    await save(key);
  };

  const registerDevice = async () => {
    setSaving(true);
    setDeviceMessage(null);
    try {
      const registered = await enablePush(publicKey, { wait: true });
      setDeviceMessage(
        registered
          ? 'Dispositivo registrado para recibir avisos. Revisa también los ajustes de notificaciones del móvil.'
          : 'Para recibir avisos en este dispositivo, permite las notificaciones.',
      );
    } catch (err) {
      setDeviceMessage(errorMessage(err, 'No se pudo registrar este dispositivo'));
    } finally {
      setSaving(false);
    }
  };

  const testDevice = async () => {
    setSaving(true);
    setDeviceMessage(null);
    try {
      await testPush(publicKey);
      setDeviceMessage(
        'Prueba aceptada por el servicio de notificaciones. Comprueba si aparece en el móvil; si no, revisa los permisos de porrApp, los modos de concentración y el resumen de notificaciones.',
      );
    } catch (err) {
      setDeviceMessage(errorMessage(err, 'No se pudo enviar la prueba'));
    } finally {
      setSaving(false);
    }
  };

  return frame(
    <>
      {PREFERENCES.map(({ key, label }) => (
        <label key={key} className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            className="w-5 h-5 shrink-0 accent-[var(--ink)]"
            checked={config[key]}
            onChange={(event) => void toggle(key, event.target.checked)}
          />
          <span className="text-[0.9375rem] font-bold leading-5 text-main">{label}</span>
        </label>
      ))}
      <span className="text-[0.75rem] text-muted">{hint}</span>
      {androidBlocked && (
        <button
          type="button"
          className="glass-btn px-3 py-2 text-[0.875rem] font-bold"
          onClick={openAppNotificationSettings}
        >
          Activarlas en los ajustes del móvil
        </button>
      )}
      {!needsIosInstall() &&
        (permission === 'default' || permission === 'granted') &&
        (config.remindersEnabled ||
          config.memberJoinedEnabled ||
          config.matchdayFinishedEnabled ||
          config.pokerEnabled ||
          config.boardGamesEnabled) && (
          <button
            type="button"
            className="glass-btn px-3 py-2 text-[0.875rem] font-bold"
            disabled={saving}
            onClick={() => void registerDevice()}
          >
            Activar avisos en este dispositivo
          </button>
        )}
      {deviceMessage && (
        <p role="status" className="m-0 text-[0.8125rem] text-muted">
          {deviceMessage}
        </p>
      )}
      {!needsIosInstall() && (permission === 'default' || permission === 'granted') && (
        <button
          type="button"
          className="glass-btn px-3 py-2 text-[0.875rem] font-bold"
          disabled={saving}
          onClick={() => void testDevice()}
        >
          Probar notificaciones
        </button>
      )}
    </>,
  );
}
