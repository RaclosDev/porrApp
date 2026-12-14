import type { ReactNode } from 'react';
import Tabs from '../Tabs';

export type RulesTab = 'scoring' | 'norms';

const TABS: { id: RulesTab; label: string }[] = [
  { id: 'scoring', label: 'Puntuación' },
  { id: 'norms', label: 'Normas' },
];

/** Pestañas "Puntuación" y "Normas" de las reglas de una liga. */
export default function RulesTabs({
  idPrefix,
  tab,
  onChange,
  badges = {},
}: {
  idPrefix: string;
  tab: RulesTab;
  onChange: (tab: RulesTab) => void;
  /** Marca junto a la etiqueta, p. ej. de cambios sin guardar. */
  badges?: Partial<Record<RulesTab, ReactNode>>;
}) {
  return (
    <Tabs
      aria-label="Reglas de la liga"
      fill
      idPrefix={`${idPrefix}-tab`}
      panelId={(id) => `${idPrefix}-panel-${id}`}
      items={TABS.map(({ id, label }) => ({
        id,
        label: (
          <>
            {label}
            {badges[id]}
          </>
        ),
      }))}
      value={tab}
      onChange={onChange}
    />
  );
}
