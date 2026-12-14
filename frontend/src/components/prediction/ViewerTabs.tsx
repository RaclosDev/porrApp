import Tabs from '../Tabs';
import { type ViewerTab } from './viewerTypes';
interface ViewerTabsProps {
  activeTab: ViewerTab;
  setActiveTab: (tab: ViewerTab) => void;
}

const TABS: { id: ViewerTab; label: string }[] = [
  { id: 'groups', label: 'Grupos' },
  { id: 'thirds', label: 'Terceros' },
  { id: 'bracket', label: 'Cuadro' },
];

/** Pestañas para cambiar entre grupos, terceros y cuadro. */
export default function ViewerTabs({ activeTab, setActiveTab }: ViewerTabsProps) {
  return (
    <Tabs
      className="mx-auto mb-5 mt-[5px] max-w-130"
      aria-label="Secciones de la porra"
      fill
      idPrefix="viewer-tab"
      items={TABS}
      value={activeTab}
      onChange={setActiveTab}
    />
  );
}
