import { createContext } from 'react';
import { confirmAction } from '../../utils/confirmAction';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../../utils/unsavedChanges';

export const UNSAVED_FORMAT = 'Los cambios del torneo no se han guardado.';

/** El formulario del torneo dice aquí si tiene algo sin guardar: oculto en otra pestaña, no puede avisar él. */
export const FormDirty = createContext<((dirty: boolean) => void) | undefined>(undefined);

/** Para lo que cierra la mesa sin salir de la pantalla: con algo a medio cambiar, pregunta antes. */
export async function leaveDraft(go: () => void) {
  const message = unsavedChangesMessage(useUnsavedChangesStore.getState());
  if (message === null || (await confirmAction(leaveDialog(message)))) go();
}
