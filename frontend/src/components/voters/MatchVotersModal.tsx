import { useState } from 'react';
import SheetDialog from '../SheetDialog';
import { PeopleList } from '../PeopleListDialog';
import Flag from '../Flag';
import { useSession } from '../../context/leagueData';
import type { MatchVoter, MatchVoters } from '../../types/api';
import { foldText } from '../../utils/text';
import { useFlip } from '../../hooks/useFlip';

interface MatchVotersModalProps {
  voters: MatchVoters | null;
  homeTeam: string;
  awayTeam: string;
  onClose: () => void;
  /** Cruce de cuadro: no hay empate que mostrar. */
  twoWay?: boolean;
  homeLogo?: string | null;
  awayLogo?: string | null;
  /** Resultado, si ya lo hay. */
  homeScore?: number | null;
  awayScore?: number | null;
  /** Debajo del resultado: «Final», «En directo», el minuto… */
  status?: string;
  /** El partido está en juego: el estado va en rojo. */
  live?: boolean;
}

/** Cabecera de la hoja: escudo y nombre de cada equipo y el resultado en el centro. */
function Scoreboard({
  homeTeam,
  awayTeam,
  homeLogo,
  awayLogo,
  homeScore,
  awayScore,
  status,
  live = false,
}: Pick<
  MatchVotersModalProps,
  'homeTeam' | 'awayTeam' | 'homeLogo' | 'awayLogo' | 'homeScore' | 'awayScore' | 'status' | 'live'
>) {
  const hasScore = homeScore != null && awayScore != null;
  const label = hasScore
    ? `${homeTeam} ${homeScore} - ${awayScore} ${awayTeam}`
    : `${homeTeam} - ${awayTeam}`;
  const team = (name: string, logo: string | null | undefined) => (
    <span className="match-voters-team">
      <span className="match-voters-crest">
        <Flag team={name} logo={logo} style={{ width: '32px', height: '32px' }} />
      </span>
      <span className="match-voters-team-name">{name}</span>
    </span>
  );
  return (
    <>
      <span className="sr-only">{label}</span>
      <span className="match-voters-scoreboard" aria-hidden="true">
        {team(homeTeam, homeLogo)}
        <span className="match-voters-result">
          <span className={`match-voters-score${hasScore ? '' : ' is-pending'}`}>
            {hasScore ? `${homeScore} - ${awayScore}` : 'vs'}
          </span>
          {status && (
            <span className={`match-voters-status${live ? ' is-live' : ''}`}>{status}</span>
          )}
        </span>
        {team(awayTeam, awayLogo)}
      </span>
    </>
  );
}

type Side = 'home' | 'draw' | 'away';
type Filter = 'all' | Side;

/** A partir de cuánta gente sale el buscador: con pocos se ve todo de un vistazo. */
const SEARCH_FROM = 8;

/** Sin mayúsculas ni tildes, para buscar «jose» y encontrar a «José». */
const normalize = (text: string) => foldText(text).trim();

/**
 * Quién ha votado cada signo de un partido cerrado, agrupado por opción, con el porcentaje de cada
 * una. Se puede quedar solo con una opción y, si hay mucha gente, buscar por nombre.
 */
export default function MatchVotersModal(props: MatchVotersModalProps) {
  if (!props.voters) return null;
  // Montado solo con el partido abierto: filtro y búsqueda empiezan de cero en cada partido.
  return <MatchVotersSheet {...props} voters={props.voters} />;
}

function MatchVotersSheet({
  voters,
  homeTeam,
  awayTeam,
  onClose,
  twoWay: onlyWinner = false,
  ...match
}: MatchVotersModalProps & { voters: MatchVoters }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const { userId } = useSession();
  const twoWay = onlyWinner || Boolean(voters.twoWay);
  /** «2-1», si en el partido se predice el marcador y esta persona lo dio. */
  const scoreOf = ({ homeScore, awayScore }: MatchVoter) =>
    voters.scorePick && homeScore != null && awayScore != null ? `${homeScore}-${awayScore}` : '';
  const isMe = (voter: MatchVoter) => voter.userId === Number(userId);

  const allGroups: { key: Side; sign: string; title: string; list: MatchVoter[] }[] = [
    { key: 'home', sign: twoWay ? homeTeam : '1', title: `Gana ${homeTeam}`, list: voters.home },
    { key: 'draw', sign: 'X', title: 'Empate', list: voters.draw },
    { key: 'away', sign: twoWay ? awayTeam : '2', title: `Gana ${awayTeam}`, list: voters.away },
  ];
  const groups = allGroups.filter(({ key }) => !twoWay || key !== 'draw');

  const total = groups.reduce((sum, group) => sum + group.list.length, 0);
  const percent = (count: number) => (total ? Math.round((count / total) * 100) : 0);
  const needle = normalize(query);
  const matches = (voter: MatchVoter) => !needle || normalize(voter.name).includes(needle);
  const shown = groups
    .filter(({ key }) => filter === 'all' || filter === key)
    .map((group) => ({
      ...group,
      visible: group.list
        .filter(matches)
        // Tú, el primero, como en las caras de la tarjeta; después, los marcadores iguales juntos.
        .sort(
          (a, b) =>
            Number(isMe(b)) - Number(isMe(a)) ||
            Number(!scoreOf(a)) - Number(!scoreOf(b)) ||
            scoreOf(a).localeCompare(scoreOf(b), 'es', { numeric: true }),
        ),
    }))
    // Al buscar se ocultan las opciones sin nadie con ese nombre.
    .filter((group) => !needle || group.visible.length > 0);

  // Al filtrar o buscar, los bloques que siguen se deslizan a su sitio.
  const bodyRef = useFlip<HTMLDivElement>(`${filter}|${needle}`);

  const filters: { key: Filter; label: string; name: string; count: number }[] = [
    { key: 'all', label: 'Todos', name: 'Todos', count: total },
    ...groups.map(({ key, sign, title, list }) => ({
      key,
      label: sign,
      name: title,
      count: list.length,
    })),
  ];

  return (
    <SheetDialog
      title={<Scoreboard homeTeam={homeTeam} awayTeam={awayTeam} {...match} />}
      onClose={onClose}
      className="match-voters-sheet"
    >
      <div className="match-voters-tools">
        {total > 0 && (
          <div className="match-voters-bar" aria-hidden="true">
            {groups.map(({ key, list }) =>
              list.length > 0 ? (
                <i key={key} className={`is-${key}`} style={{ flexGrow: list.length }} />
              ) : null,
            )}
          </div>
        )}
        <div className="match-voters-filters" role="group" aria-label="Filtrar por opción">
          {filters.map(({ key, label, name, count }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              aria-label={`${name} (${count})`}
              onClick={() => setFilter(key)}
              className={`match-voters-filter${key === 'all' ? ' is-all' : ''}${filter === key ? ' is-active' : ''}`}
            >
              <span className="min-w-0 truncate">{label}</span>
              <b>{count}</b>
            </button>
          ))}
        </div>
        {total >= SEARCH_FROM && (
          <input
            type="search"
            className="glass-input match-voters-search"
            placeholder="Buscar participante"
            aria-label="Buscar participante"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
      </div>

      <div className="sheet-dialog-body" ref={bodyRef}>
        {shown.length === 0 && <p className="sheet-dialog-status">Nadie se llama así.</p>}
        {shown.map(({ key, sign, title, list, visible }) => (
          <section
            key={key}
            data-flip-key={key}
            className="match-voters-group"
            aria-label={`${sign} · ${title}`}
          >
            <h3 className="match-voters-heading">
              {!twoWay && <span className="match-voters-sign">{sign}</span>}
              <span className="min-w-0 truncate">{title}</span>
              <span className="match-voters-count">
                {list.length} · {percent(list.length)}%
              </span>
            </h3>
            {visible.length === 0 ? (
              <p className="sheet-dialog-status">Nadie</p>
            ) : (
              <PeopleList
                people={visible.map((voter) => ({
                  userId: voter.userId,
                  name: voter.name,
                  avatarUrl: voter.avatarUrl,
                  badge: isMe(voter) ? 'Tú' : undefined,
                  value: scoreOf(voter),
                }))}
              />
            )}
          </section>
        ))}
      </div>
    </SheetDialog>
  );
}
