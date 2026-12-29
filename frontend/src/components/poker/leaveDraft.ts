import { confirmAction } from '../../utils/confirmAction';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../../utils/unsavedChanges';

/** Para lo que cierra la mesa sin salir de la pantalla: con algo a medio cambiar, pregunta antes. */
export async function leaveDraft(go: () => void) {
  const message = unsavedChangesMessage(useUnsavedChangesStore.getState());
  if (message === null || (await confirmAction(leaveDialog(message)))) go();
}
