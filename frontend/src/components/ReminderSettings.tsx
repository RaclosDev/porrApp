import { useState, type ReactNode, type Ref } from 'react';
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
import { openAppNotificationSettings } from '../services/nativePush';
import { useRecheckOnReturn } from '../hooks/useRecheckOnReturn';
import { PUSH_CONFIG_QUERY_KEY } from './layout/PushReminderPrompt';
import { errorMessage } from '../utils/errors';

/**
 * Preferencias de avisos: recordatorio una hora antes del cierre de cada partido sin predicción,
 * aviso cuando alguien se une a una de tus ligas, aviso al terminar una jornada, y los avisos de las
 * ligas de póker y de juegos de mesa, cada uno con su casilla. La sección sale
 * siempre, para que «Avisos» del menú de cuenta tenga adónde llevar: sin claves de push en el
 * servidor, dice que no están disponibles.
 */
export default function ReminderSettings({ sectionRef }: { sectionRef?: Ref<HTMLElement> }) {
  const queryClient = useQueryClient();
  const { data: config, isPending } = useQuery({
    queryKey: PUSH_CONFIG_QUERY_KEY,
    queryFn: fetchPushConfig,
    staleTime: 60_000,
    retry: 2,
  });
  const [saving, setSaving] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState<string | null>(null);
  // Al volver de los ajustes del móvil se vuelve a leer el permiso.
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
  if (!config?.publicKey) {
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
  const hint = needsIosInstall()
    ? 'En iPhone y iPad llegan solo con porrApp añadida a la pantalla de inicio.'
    : androidBlocked
      ? 'Las notificaciones de PorrApp están desactivadas en este móvil.'
      : permission === 'denied'
        ? 'Las notificaciones están bloqueadas en este navegador: actívalas en sus ajustes.'
        : permission === 'unsupported'
          ? 'Este navegador no admite notificaciones.'
          : 'Te avisamos antes de que cierre un partido sin tu predicción, cuando alguien entra en tus ligas, cuando termina una jornada y cuando hay torneo de póker o día de juego en tus ligas.';

  const toggle = async (key: keyof PushPreferences, enabled: boolean) => {
    setDeviceMessage(null);
    if (enabled && androidBlocked) {
      openAppNotificationSettings();
      return;
    }
    // Optimista (O1): la casilla cambia al momento y vuelve atrás si algo falla.
    const setValue = (value: boolean) =>
      queryClient.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (current) =>
        current ? { ...current, [key]: value } : current,
      );
    setValue(enabled);
    try {
      if (enabled && !(await enablePush(publicKey))) {
        setValue(!enabled);
        toast('Para recibir avisos en este dispositivo, permite las notificaciones.');
        return;
      }
      await setPushPreferences({ [key]: enabled });
    } catch (err) {
      setValue(!enabled);
      toast.error(errorMessage(err, 'No se pudo guardar la preferencia'));
    }
  };

  const registerDevice = async () => {
    setSaving(true);
    setDeviceMessage(null);
    try {
      const registered = await enablePush(publicKey);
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
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="w-5 h-5 accent-[var(--ink)]"
          checked={config.remindersEnabled}
          onChange={(event) => void toggle('remindersEnabled', event.target.checked)}
        />
        <span className="text-[0.9375rem] font-bold text-main">
          Recordarme las predicciones pendientes
        </span>
      </label>
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="w-5 h-5 accent-[var(--ink)]"
          checked={config.memberJoinedEnabled}
          onChange={(event) => void toggle('memberJoinedEnabled', event.target.checked)}
        />
        <span className="text-[0.9375rem] font-bold text-main">
          Avisarme cuando alguien se una a mis ligas
        </span>
      </label>
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="w-5 h-5 accent-[var(--ink)]"
          checked={config.matchdayFinishedEnabled}
          onChange={(event) => void toggle('matchdayFinishedEnabled', event.target.checked)}
        />
        <span className="text-[0.9375rem] font-bold text-main">
          Avisarme cuando termine una jornada, con el ranking
        </span>
      </label>
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="w-5 h-5 accent-[var(--ink)]"
          checked={config.pokerEnabled}
          onChange={(event) => void toggle('pokerEnabled', event.target.checked)}
        />
        <span className="text-[0.9375rem] font-bold text-main">
          Avisarme de los torneos y del reloj de mis ligas de póker
        </span>
      </label>
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="w-5 h-5 accent-[var(--ink)]"
          checked={config.boardGamesEnabled}
          onChange={(event) => void toggle('boardGamesEnabled', event.target.checked)}
        />
        <span className="text-[0.9375rem] font-bold text-main">
          Avisarme cuando empiece un día de juego en mis ligas de juegos de mesa
        </span>
      </label>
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
