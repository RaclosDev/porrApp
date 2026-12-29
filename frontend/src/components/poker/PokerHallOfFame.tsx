import { useMemo, useState } from 'react';
import { useKeptChoice } from '../../hooks/useKeptChoice';
import EmptyState from '../EmptyState';
import SheetDialog from '../SheetDialog';
import { RosterAvatar } from '../RosterFaces';
import Tabs from '../Tabs';
import HallBadge from './HallBadge';
import type { PokerSession } from '../../services/endpoints/poker';
import { pokerHallOfFame, type HallTitle, type PokerNames } from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';

type Period = 'all' | 'year';

/** Cuántos puestos enseña la hoja de un título antes de resumir el resto. */
const SHEET_ROWS = 5;

/** Una ficha por título: su medalla y quien lo lleva. Al pulsarla se abre la hoja con la clasificación. */
function TitleCard({ title, onOpen }: { title: HallTitle; onOpen: () => void }) {
  const [winner] = title.podium;
  const holders = title.podium.filter((entry) => entry.rank === 1).length;
  return (
    <article className="hall-title" aria-labelledby={`hall-${title.id}`}>
      <button type="button" className="hall-title-toggle" aria-haspopup="dialog" onClick={onOpen}>
        <HallBadge id={title.id} size={42} className="hall-title-icon" />
        <span className="hall-title-text">
          <span id={`hall-${title.id}`} className="hall-title-name">
            {title.name}
          </span>
          <span className="hall-title-winner">
            <RosterAvatar playerId={winner.playerId} name={winner.name} size={20} />
            <strong>{winner.name}</strong>
            {holders > 1 && (
              <span className="hall-title-tied" title={`Empatado con ${holders - 1} más`}>
                +{holders - 1}
              </span>
            )}
          </span>
          <span className="hall-title-value">{winner.label}</span>
        </span>
      </button>
    </article>
  );
}

/** La hoja de un título: su medalla en grande y la clasificación, con los empates en el mismo puesto. */
function TitleSheet({ title, onClose }: { title: HallTitle; onClose: () => void }) {
  const shown = title.podium.slice(0, SHEET_ROWS);
  const extra = title.podium.length - shown.length;
  return (
    <SheetDialog
      title={title.name}
      subtitle={title.tagline}
      onClose={onClose}
      className="hall-sheet"
    >
      <div className="sheet-dialog-body hall-sheet-body">
        <div className="hall-sheet-hero">
          <HallBadge id={title.id} size={156} className="hall-sheet-art" />
        </div>
        <ol className="hall-rank" aria-label={`Clasificación de ${title.name}`}>
          {shown.map((entry) => (
            <li
              key={entry.playerId}
              className={`hall-rank-row${entry.rank === 1 ? ' is-top' : ''}`}
            >
              <span className="hall-rank-place">{entry.rank}.º</span>
              <RosterAvatar playerId={entry.playerId} name={entry.name} size={36} />
              <span className="hall-rank-name">{entry.name}</span>
              <span className="hall-rank-value">{entry.label}</span>
            </li>
          ))}
        </ol>
        {extra > 0 && <p className="poker-note hall-title-more">y {extra} más</p>}
      </div>
    </SheetDialog>
  );
}

export default function PokerHallOfFame({
  leagueId = '',
  sessions,
  players,
}: {
  leagueId?: string;
  sessions: PokerSession[];
  players?: PokerNames;
}) {
  const [chosen, setPeriod] = useKeptChoice('pokerHall', leagueId);
  const period: Period = chosen === 'year' ? 'year' : 'all';
  const [openId, setOpenId] = useState<string | null>(null);
  const year = new Date().getFullYear();
  const titles = useMemo(
    () => pokerHallOfFame(sessions, { season: period === 'year' ? year : null, players }),
    [sessions, players, period, year],
  );
  const opened = titles.find((title) => title.id === openId);
  return (
    <section className="paper-panel album-sheet poker-panel hall-of-fame">
      <div className="hall-header">
        <h2>Salón de la fama</h2>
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
          {titles.map((title) => (
            <TitleCard key={title.id} title={title} onOpen={() => setOpenId(title.id)} />
          ))}
        </div>
      )}
      {opened && <TitleSheet title={opened} onClose={() => setOpenId(null)} />}
    </section>
  );
}
