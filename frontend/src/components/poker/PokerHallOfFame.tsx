import { Award } from 'lucide-react';
import { useMemo, useState } from 'react';
import EmptyState from '../EmptyState';
import RosterPodium from '../RosterPodium';
import Tabs from '../Tabs';
import type { PokerSession } from '../../services/endpoints/poker';
import { pokerHallOfFame, type HallTitle } from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';

type Period = 'all' | 'year';

/** Un podio por título: más de tres con el mismo dato se resumen en «y N más». */
function TitleCard({ title, first }: { title: HallTitle; first: boolean }) {
  const shown = title.podium.slice(0, 3);
  const extra = title.podium.length - shown.length;
  return (
    <article
      className={`hall-title${first ? ' is-first' : ''}`}
      aria-labelledby={`hall-${title.id}`}
    >
      <header className="hall-title-head">
        <Award aria-hidden="true" size={22} className="hall-title-icon" />
        <div>
          <h3 id={`hall-${title.id}`} className="hall-title-name">
            {title.name}
          </h3>
          <p className="poker-note hall-title-tagline">{title.tagline}</p>
        </div>
      </header>
      <RosterPodium
        label={`Podio de ${title.name}`}
        places={shown.map((entry) => ({
          playerId: entry.playerId,
          name: entry.name,
          value: entry.label,
          place: entry.rank,
        }))}
      />
      {extra > 0 && <p className="poker-note hall-title-more">y {extra} más con el mismo dato</p>}
    </article>
  );
}

export default function PokerHallOfFame({ sessions }: { sessions: PokerSession[] }) {
  const [period, setPeriod] = useState<Period>('all');
  const year = new Date().getFullYear();
  const titles = useMemo(
    () => pokerHallOfFame(sessions, { season: period === 'year' ? year : null }),
    [sessions, period, year],
  );
  return (
    <section className="paper-panel album-sheet poker-panel hall-of-fame">
      <h2>Hall of Fame</h2>
      <Tabs
        className="hall-period"
        aria-label="Periodo"
        size="sm"
        value={period}
        onChange={setPeriod}
        items={[
          { id: 'all', label: 'Siempre' },
          { id: 'year', label: 'Este año' },
        ]}
      />
      {titles.length === 0 ? (
        <EmptyState
          icon="stats"
          title="Aún no hay títulos"
          action={{ to: pokerRoutes.table.to, label: 'Ir a la mesa' }}
        >
          {period === 'year'
            ? 'Este año todavía no hay torneos suficientes para repartir títulos.'
            : 'Con unos cuantos torneos cerrados y varios jugadores empezarán a salir los títulos.'}
        </EmptyState>
      ) : (
        <div className="hall-grid">
          {titles.map((title, index) => (
            <TitleCard key={title.id} title={title} first={index === 0} />
          ))}
        </div>
      )}
    </section>
  );
}
