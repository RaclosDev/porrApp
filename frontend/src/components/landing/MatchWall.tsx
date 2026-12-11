/**
 * Muro de la portada: filas de tarjetas de partido de ejemplo que pasan despacio detrás del titular.
 * Es decorativo (aria-hidden) y solo CSS: cada fila se duplica para que el bucle no tenga corte. Los
 * escudos van como fondo y no como <img>: esta primera pantalla se prerenderiza oculta en todas las
 * páginas (seo/landingShell.tsx) y un fondo de un elemento oculto no se descarga.
 */

type Side = { crest: number; name: string; score: string };
type Match = {
  round: string;
  open: boolean;
  home: Side;
  away: Side;
  prediction: string;
  points: number | null;
};

/** Escudo de ESPN por su número, el mismo que usa la app. */
const crestUrl = (id: number) => `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`;

const m = (
  round: string,
  home: string,
  homeCrest: number,
  homeScore: number | null,
  away: string,
  awayCrest: number,
  awayScore: number | null,
  prediction: string,
  points: number | null,
): Match => ({
  round,
  open: homeScore === null,
  home: { crest: homeCrest, name: home, score: homeScore === null ? '–' : String(homeScore) },
  away: { crest: awayCrest, name: away, score: awayScore === null ? '–' : String(awayScore) },
  prediction,
  points,
});

/**
 * Partidos de la liga de la demo (public/demo-data.json): LaLiga, jornadas 10 a 12 con su resultado
 * real y la predicción y los puntos de la demo, y la 13 aún por jugar.
 */
const ROWS: { matches: Match[]; seconds: number; reverse?: boolean }[] = [
  {
    seconds: 118,
    matches: [
      m('J10', 'Alavés', 96, 1, 'Málaga', 99, 1, 'X', 3),
      m('J10', 'Rayo Vallecano', 101, 0, 'Elche', 3751, 3, 'X', 0),
      m('J10', 'Racing Santander', 87, 2, 'Espanyol', 88, 1, '1', 3),
      m('J10', 'Valencia', 94, 1, 'Villarreal', 102, 2, '2', 3),
      m('J10', 'Atlético Madrid', 1068, 1, 'Deportivo', 90, 0, '1', 3),
      m('J10', 'Athletic Club', 93, 4, 'Getafe', 2922, 0, '1', 3),
    ],
  },
  {
    seconds: 96,
    reverse: true,
    matches: [
      m('J11', 'Villarreal', 102, 0, 'Espanyol', 88, 1, '2-1', 0),
      m('J11', 'Levante', 1538, 0, 'Atlético Madrid', 1068, 2, '1-2', 3),
      m('J11', 'Rayo Vallecano', 101, 3, 'Celta Vigo', 85, 0, '1-2', 0),
      m('J11', 'Real Betis', 244, 2, 'Málaga', 99, 1, '2-1', 3),
      m('J11', 'Barcelona', 83, 6, 'Alavés', 96, 1, '2-1', 3),
      m('J11', 'Getafe', 2922, 3, 'Sevilla', 243, 1, '2-1', 3),
    ],
  },
  {
    seconds: 140,
    matches: [
      m('J12', 'Sevilla', 243, 0, 'Alavés', 96, 0, '1', 0),
      m('J12', 'Málaga', 99, 1, 'Racing Santander', 87, 2, '2', 3),
      m('J12', 'Espanyol', 88, 0, 'Deportivo', 90, 0, '2', 0),
      m('J12', 'Osasuna', 97, 1, 'Athletic Club', 93, 1, 'X', 3),
      m('J12', 'Valencia', 94, 0, 'Real Madrid', 86, 3, '2', 3),
      m('J12', 'Elche', 3751, 0, 'Real Betis', 244, 2, '2', 3),
    ],
  },
  {
    seconds: 76,
    reverse: true,
    matches: [
      m('J13', 'Athletic Club', 93, null, 'Espanyol', 88, null, '1', null),
      m('J13', 'Alavés', 96, null, 'Deportivo', 90, null, '1', null),
      m('J13', 'Rayo Vallecano', 101, null, 'Valencia', 94, null, 'X', null),
      m('J13', 'Sevilla', 243, null, 'Real Betis', 244, null, 'X', null),
      m('J13', 'Real Madrid', 86, null, 'Celta Vigo', 85, null, '1', null),
      m('J13', 'Barcelona', 83, null, 'Villarreal', 102, null, 'X', null),
    ],
  },
];

function Team({ side }: { side: Side }) {
  return (
    <div className="match-card__team">
      <span
        className="match-card__crest"
        style={{ backgroundImage: `url(${crestUrl(side.crest)})` }}
      />
      <span className="match-card__name">{side.name}</span>
      <span className="match-card__score">{side.score}</span>
    </div>
  );
}

/** Tarjeta de partido: jornada y estado, los dos equipos, tu predicción y los puntos. */
function MatchCard({ match }: { match: Match }) {
  const points =
    match.points === null ? (
      <span className="match-card__points match-card__points--pending">por jugar</span>
    ) : (
      <span className={`match-card__points${match.points > 0 ? ' match-card__points--won' : ''}`}>
        {match.points > 0 ? `+${match.points}` : '0'}
      </span>
    );
  return (
    <div className="match-card">
      <div className="match-card__head">
        <span>LaLiga · {match.round}</span>
        <b>{match.open ? 'Abierto' : 'Final'}</b>
      </div>
      <Team side={match.home} />
      <Team side={match.away} />
      <div className="match-card__foot">
        <span>
          Tu predicción: <b>{match.prediction}</b>
        </span>
        {points}
      </div>
    </div>
  );
}

export default function MatchWall() {
  return (
    <div className="match-wall" aria-hidden="true">
      {ROWS.map((row, index) => (
        <div
          key={index}
          className={`match-wall__row match-wall__row--${index + 1}${row.reverse ? ' match-wall__row--reverse' : ''}`}
          style={{ '--wall-seconds': `${row.seconds}s` } as React.CSSProperties}
        >
          {[...row.matches, ...row.matches].map((match, n) => (
            <MatchCard key={n} match={match} />
          ))}
        </div>
      ))}
    </div>
  );
}
