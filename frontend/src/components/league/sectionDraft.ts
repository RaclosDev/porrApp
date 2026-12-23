import { createContext, useContext, useEffect } from 'react';

/** Avisa al panel de administración de que una sección con su propio «Guardar» tiene algo a medias. */
export const SectionDraftContext = createContext<(section: string, dirty: boolean) => void>(
  () => {},
);

/** Declara que esta sección tiene cambios sin guardar: el panel pregunta antes de perderlos. */
export function useSectionDraft(section: string, dirty: boolean) {
  const report = useContext(SectionDraftContext);
  useEffect(() => {
    if (!dirty) return undefined;
    report(section, true);
    return () => report(section, false);
  }, [report, section, dirty]);
}
