import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { deletePasskey, fetchPasskeys, type PasskeySummary } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { isPasskeyCancel, passkeysSupported } from '../utils/webauthn';
import {
  addPasskeyOnThisDevice,
  isDuplicatePasskey,
  markPasskeyPromptAnswered,
} from '../utils/passkeyPrompt';
import { errorMessage } from '../utils/errors';
import { confirmAction } from '../utils/confirmAction';
import { useFlip } from '../hooks/useFlip';
import LoadError from './LoadError';

const PASSKEYS_QUERY_KEY = ['passkeys'] as const;

const dateFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * Llaves de acceso de la cuenta: con una, se entra con Face ID, huella o PIN sin pasar por Google.
 * Útil sobre todo en la app instalada en iPhone, que no ve la sesión de Google de Safari.
 */
export default function PasskeySettings() {
  const queryClient = useQueryClient();
  const userId = useAppStore((state) => state.userId);
  const supported = passkeysSupported();
  const {
    data: passkeys,
    isError,
    refetch,
  } = useQuery({
    queryKey: PASSKEYS_QUERY_KEY,
    queryFn: fetchPasskeys,
    enabled: supported,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  // Al borrar o añadir una llave, las demás filas se deslizan a su sitio (T10).
  const listRef = useFlip<HTMLUListElement>(
    (passkeys ?? []).map((passkey) => passkey.id).join(','),
  );
  // Los botones se apagan mientras se borra y el foco se pierde: al terminar va a este elemento.
  const addButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (busy || !refocus.current) return;
    refocus.current.focus();
    refocus.current = null;
  }, [busy, passkeys]);
  if (!supported) return null;

  const setPasskeys = (list: PasskeySummary[]) =>
    queryClient.setQueryData<PasskeySummary[]>(PASSKEYS_QUERY_KEY, list);

  const add = async () => {
    setBusy(true);
    try {
      const saved = await addPasskeyOnThisDevice();
      setPasskeys([...(passkeys ?? []), saved]);
      markPasskeyPromptAnswered(userId);
      toast.success('Llave de acceso añadida. La próxima vez entra con ella.');
    } catch (err) {
      if (isPasskeyCancel(err)) return;
      if (isDuplicatePasskey(err)) {
        toast('Este dispositivo ya tiene una llave de acceso de tu cuenta.');
        return;
      }
      toast.error(errorMessage(err, 'No se pudo añadir la llave de acceso'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (passkey: PasskeySummary, button: HTMLButtonElement) => {
    if (
      !(await confirmAction({
        title: `¿Borrar la llave «${passkey.name}»?`,
        message: 'Ya no podrás entrar con ella.',
        confirmLabel: 'Borrar llave',
      }))
    )
      return;
    setBusy(true);
    refocus.current = button;
    try {
      setPasskeys(await deletePasskey(passkey.id));
      refocus.current = addButton.current;
      toast.success(`Llave «${passkey.name}» borrada.`);
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudo borrar la llave de acceso'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-2" aria-labelledby="passkey-settings-title">
      <h3 id="passkey-settings-title" className="m-0 text-[0.9375rem] font-bold text-main">
        Llaves de acceso
      </h3>
      <span className="text-[0.75rem] text-muted">
        Entra con Face ID, huella o el PIN del dispositivo, sin escribir tu cuenta ni tu contraseña.
      </span>
      {isError && !passkeys && (
        <LoadError message="No se pudieron cargar tus llaves." onRetry={refetch} />
      )}
      {passkeys && passkeys.length > 0 && (
        <ul ref={listRef} className="m-0 flex list-none flex-col gap-1.5 p-0">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              data-flip-key={passkey.id}
              className="panel-in flex items-center gap-2 text-[0.875rem] text-main"
            >
              <KeyRound size={16} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="font-bold">{passkey.name}</span>
                <span className="block text-[0.75rem] text-muted">
                  Añadida el {dateFormat.format(new Date(passkey.createdAt))}
                  {passkey.lastUsedAt &&
                    ` · usada el ${dateFormat.format(new Date(passkey.lastUsedAt))}`}
                </span>
              </span>
              <button
                type="button"
                className="glass-btn header-icon-btn shrink-0"
                aria-label={`Borrar la llave ${passkey.name}`}
                title="Borrar"
                disabled={busy}
                onClick={(event) => void remove(passkey, event.currentTarget)}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        ref={addButton}
        type="button"
        className="glass-btn text-[0.8125rem] self-start flex items-center gap-1.5"
        disabled={busy}
        onClick={() => void add()}
      >
        <KeyRound size={14} aria-hidden="true" />
        {busy ? 'Un momento…' : 'Añadir llave en este dispositivo'}
      </button>
    </section>
  );
}
