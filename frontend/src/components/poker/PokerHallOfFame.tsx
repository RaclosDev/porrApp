import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import EmptyState from '../EmptyState';
import RosterPodium from '../RosterPodium';
import { RosterAvatar } from '../RosterFaces';
import Tabs from '../Tabs';
import HallBadge, { hallBadgeHasArt } from './HallBadge';
import type { PokerSession } from '../../services/endpoints/poker';
import { pokerHallOfFame, type HallTitle } from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';

type Period = 'all' | 'year';

/**
 * Una ficha pequeña por título con solo quien lo lleva; al pulsarla se despliega, con animación,
 * el podio completo. Más de tres con el mismo dato se resumen en «y N más».
 */
function TitleCard({
  title,
  first,
  open,
  onToggle,
}: {
  title: HallTitle;
  first: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const [winner] = title.podium;
  const holders = title.podium.filter((entry) => entry.rank === 1).length;
  const shown = title.podium.slice(0, 3);
  const extra = title.podium.length - shown.length;
  const bodyId = `hall-body-${title.id}`;
  const art = hallBadgeHasArt(title.id);
  return (
    <article
      className={`hall-title${first ? ' is-first' : ''}${open ? ' is-open' : ''}`}
      aria-labelledby={`hall-${title.id}`}
    >
      <button
        type="button"
        className="hall-title-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="hall-title-head">
          <HallBadge id={title.id} size={40} className="hall-title-icon" />
          <span id={`hall-${title.id}`} className="hall-title-name">
            {title.name}
          </span>
          <ChevronDown aria-hidden="true" size={16} className="hall-title-chevron" />
        </span>
        <span className="hall-title-winner">
          <RosterAvatar playerId={winner.playerId} name={winner.name} size={32} />
          <span className="hall-title-winner-text">
            <strong>{holders > 1 ? `${winner.name} y ${holders - 1} más` : winner.name}</strong>
            <span>{winner.label}</span>
          </span>
        </span>
      </button>
      <div id={bodyId} className="hall-title-body" aria-hidden={!open}>
        <div className="hall-title-body-inner">
          {art && <HallBadge id={title.id} size={132} className="hall-title-art" />}
          <p className="poker-note hall-title-tagline">{title.tagline}</p>
          <RosterPodium
            label={`Podio de ${title.name}`}
            places={shown.map((entry) => ({
              playerId: entry.playerId,
              name: entry.name,
              value: entry.label,
              place: entry.rank,
            }))}
          />
          {extra > 0 && (
            <p className="poker-note hall-title-more">y {extra} más con el mismo dato</p>
          )}
        </div>
      </div>
    </article>
  );
}

export default function PokerHallOfFame({ sessions }: { sessions: PokerSession[] }) {
  const [period, setPeriod] = useState<Period>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const year = new Date().getFullYear();
  const titles = useMemo(
    () => pokerHallOfFame(sessions, { season: period === 'year' ? year : null }),
    [sessions, period, year],
  );
  return (
    <section className="paper-panel album-sheet poker-panel hall-of-fame">
      <div className="hall-header">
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
      </div>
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
            <TitleCard
              key={title.id}
              title={title}
              first={index === 0}
              open={openId === title.id}
              onToggle={() => setOpenId(openId === title.id ? null : title.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
