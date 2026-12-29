import { createContext, useCallback, useContext, useEffect, useState } from 'react';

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

/** Para el panel: si alguna sección tiene algo a medias, y cómo lo avisan (`SectionDraftContext`). */
export function useSectionDrafts() {
  const [sections, setSections] = useState<readonly string[]>([]);
  const report = useCallback(
    (section: string, dirty: boolean) =>
      setSections((current) => {
        const others = current.filter((item) => item !== section);
        return dirty ? [...others, section] : others;
      }),
    [],
  );
  return [sections.length > 0, report] as const;
}
