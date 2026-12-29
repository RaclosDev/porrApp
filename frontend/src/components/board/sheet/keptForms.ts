import { useAppStore } from '../../../store/useAppStore';
import { readJsonDraft, removeDraft, writeDraft } from '../../../utils/drafts';
import type { KeptForm, KeptForms, SheetForm } from './sheetTypes';

/** Lo de una sola hoja, la última en la que se escribió. */
interface Kept {
  match: string;
  /** Con otros lados no se sabe de quién era cada casilla: no se pone. */
  sides: string;
  forms: Partial<Record<SheetForm, KeptForm>>;
}

/** Lo escrito sin guardar en la hoja de una partida, por cuenta y liga, como los demás borradores. */
export function keptForms(leagueId: string, match: string, sides: string): KeptForms {
  const formsOf = (userId: string) => {
    const kept = readJsonDraft('board', leagueId, userId) as Kept | undefined;
    return kept?.match === match && kept.sides === sides ? kept.forms : undefined;
  };
  return {
    read: (form) => {
      const { userId } = useAppStore.getState();
      return userId ? formsOf(userId)?.[form] : undefined;
    },
    write: (form, text) => {
      const { userId } = useAppStore.getState();
      if (!userId) return;
      const { [form]: before, ...others } = formsOf(userId) ?? {};
      if (text) {
        const forms = { ...others, [form]: JSON.parse(text) as KeptForm };
        writeDraft('board', leagueId, userId, { match, sides, forms } satisfies Kept);
      } else if (before) {
        if (Object.keys(others).length > 0)
          writeDraft('board', leagueId, userId, { match, sides, forms: others } satisfies Kept);
        else removeDraft('board', leagueId, userId);
      }
    },
  };
}
