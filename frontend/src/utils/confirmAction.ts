import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Texto del botón que ejecuta la acción; nombra la acción, no un «Aceptar» genérico. */
  confirmLabel: string;
  /** Líneas de detalle que se listan bajo el mensaje, p. ej. el reparto de premios. */
  details?: string[];
  cancelLabel?: string;
  /** `neutral` para lo que no borra nada: el botón no sale en rojo. */
  tone?: 'danger' | 'neutral';
  /** Pregunta por una navegación retenida (`LeaveGuard`), que ya mueve ella el historial. */
  holdsNavigation?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (answer: boolean | null) => void;
  /** Lo que se pasó al abrirla: identifica de quién es (`closeConfirm`). */
  asked: ConfirmOptions;
}

export const useConfirmStore = create<{ request: ConfirmRequest | null }>(() => ({
  request: null,
}));

const ask = (options: ConfirmOptions, resolve: ConfirmRequest['resolve']) => {
  useConfirmStore.getState().request?.resolve(null);
  useConfirmStore.setState({ request: { ...options, resolve, asked: options } });
};

/** Pregunta con dos respuestas que hacen algo: cerrarla sin pulsar ninguna resuelve `null`. */
export const askChoice = (options: ConfirmOptions) =>
  new Promise<boolean | null>((resolve) => ask(options, resolve));

/**
 * Pide confirmación en el diálogo de papel de la app en lugar del `window.confirm` del navegador.
 * Resuelve `true` solo si se pulsa el botón de la acción; cerrar o cancelar resuelve `false`.
 */
export const confirmAction = (options: ConfirmOptions) =>
  new Promise<boolean>((resolve) => ask(options, (answer) => resolve(answer === true)));

/** Solo para el diálogo. `null`: se cierra sin contestar (Atrás, Escape o tocar fuera). */
export function answerConfirm(answer: boolean | null) {
  const { request } = useConfirmStore.getState();
  if (!request) return;
  useConfirmStore.setState({ request: null });
  request.resolve(answer);
}

/** Quien abrió una pregunta la retira, sin contestar. Si en pantalla hay otra, no se toca. */
export function closeConfirm(asked: ConfirmOptions) {
  if (useConfirmStore.getState().request?.asked === asked) answerConfirm(null);
}
