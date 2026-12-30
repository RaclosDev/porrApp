import { useState, type ReactNode } from 'react';
import type { Competition } from '../../types/api';
import { deviceTimeZone } from '../../utils/deviceTime';
import SearchField from '../SearchField';
import Tabs from '../Tabs';
import { FOOTBALL_REGIONS, matchesCompetition, regionOfTimeZone } from './draft/footballRegions';

/**
 * Las competiciones de fútbol son muchas para una sola lista: por zonas, empezando por la de la persona, y con un
 * buscador que mira en todas. Buscando salen también las que ahora no tienen partidos, apagadas.
 */
export default function FootballCompetitions({
  competitions,
  selectedId,
  renderCard,
}: {
  competitions: Competition[];
  selectedId: number | null;
  renderCard: (competition: Competition) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const open = competitions.filter((item) => !item.finished);
  const inRegion = (id: string) => open.filter((item) => item.football?.region === id);
  const regions = FOOTBALL_REGIONS.filter(({ id }) => inRegion(id).length > 0);
  const [chosen, setChosen] = useState(
    () =>
      open.find((item) => item.id === selectedId)?.football?.region ??
      regionOfTimeZone(deviceTimeZone()),
  );
  const region = regions.find(({ id }) => id === chosen) ?? regions[0];

  const group = (title: string, items: Competition[]) =>
    items.length > 0 && (
      <div key={title} className="create-league-group">
        <h3 className="create-league-section-title">{title}</h3>
        <div className="create-league-options is-football">{items.map(renderCard)}</div>
      </div>
    );

  const search = (
    <SearchField
      id="cl-competition-search"
      label="Buscar país o competición"
      value={query}
      onChange={setQuery}
    />
  );

  if (query.trim()) {
    const found = competitions
      .filter((item) => matchesCompetition(item, query.trim()))
      .sort((a, b) => Number(Boolean(a.finished)) - Number(Boolean(b.finished)));
    return (
      <>
        {search}
        <p className={found.length ? 'sr-only' : 'create-league-hint'} role="status">
          {found.length === 0
            ? 'No está. Puedes crearla tú, aquí debajo.'
            : found.length === 1
              ? '1 competición'
              : `${found.length} competiciones`}
        </p>
        {found.length > 0 && (
          <div className="create-league-options is-football">{found.map(renderCard)}</div>
        )}
      </>
    );
  }

  return (
    <>
      {search}
      {group(
        'Selecciones',
        open.filter((item) => !item.football?.region),
      )}
      {region && (
        <div className="create-league-group">
          <Tabs
            aria-label="Zona"
            items={regions}
            value={region.id}
            onChange={setChosen}
            fill
            idPrefix="cl-region"
            panelId={() => 'cl-region-panel'}
          />
          <div id="cl-region-panel" role="tabpanel" aria-labelledby={`cl-region-${region.id}`}>
            {group(
              'Ligas',
              inRegion(region.id).filter((item) => !item.football?.cup),
            )}
            {group(
              'Copas',
              inRegion(region.id).filter((item) => item.football?.cup),
            )}
          </div>
        </div>
      )}
    </>
  );
}
