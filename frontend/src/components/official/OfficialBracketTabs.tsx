import type { Dispatch, SetStateAction } from 'react';
import Tabs, { type TabItem } from '../Tabs';

type OfficialTab = 'cuadro' | 'grupos' | 'live' | 'scorers';

interface OfficialBracketTabsProps {
  activeTab: 'cuadro' | 'grupos';
  setActiveTab: (tab: 'cuadro' | 'grupos') => void;
  activePanel: 'live' | 'scorers' | null;
  setActivePanel: Dispatch<SetStateAction<'live' | 'scorers' | null>>;
  activeGroupPichichi: boolean;
  /** Pestaña de grupos; las competiciones solo de eliminatorias no tienen. */
  showGroups?: boolean;
  /** Queda algo por jugar; terminada la competición, «Partidos» abriría una ventana vacía. */
  showMatches?: boolean;
  /** Nombre accesible de las pestañas. */
  label?: string;
  /** Texto de la pestaña de la fase previa al cuadro. */
  groupsLabel?: string;
}

/** Pestañas cuadro/grupos y accesos a directo y goleadores. */
export default function OfficialBracketTabs({
  activeTab,
  setActiveTab,
  activePanel,
  setActivePanel,
  activeGroupPichichi,
  showGroups = true,
  showMatches = true,
  label = 'Vista del cuadro oficial',
  groupsLabel = 'Grupos',
}: OfficialBracketTabsProps) {
  const onCuadro = activeTab === 'cuadro';
  const items: TabItem<OfficialTab>[] = [
    ...(showMatches ? [{ id: 'live' as const, label: 'Partidos' }] : []),
    { id: 'cuadro', label: 'Cuadro' },
    ...(showGroups ? [{ id: 'grupos' as const, label: groupsLabel }] : []),
    ...(activeGroupPichichi ? [{ id: 'scorers' as const, label: 'Pichichi' }] : []),
  ];
  // Una sola pestaña no lleva a ningún sitio.
  if (items.length < 2) return null;
  return (
    <Tabs
      className="mx-auto mb-5 mt-[5px] max-w-130"
      aria-label={label}
      fill
      idPrefix="official-tab"
      items={items}
      // Con un panel abierto (directo o goleadores) es la pestaña marcada, sobre el cuadro.
      value={onCuadro ? (activePanel ?? 'cuadro') : activeTab}
      onChange={(id) => {
        if (id === 'live' || id === 'scorers') {
          // Los paneles salen sobre el cuadro.
          if (!onCuadro) setActiveTab('cuadro');
          setActivePanel((p) => (p === id && onCuadro ? null : id));
        } else {
          // Elegir una pestaña de vista cierra el panel de directo o de goleadores.
          if (id === 'cuadro') setActivePanel(null);
          setActiveTab(id);
        }
      }}
    />
  );
}
