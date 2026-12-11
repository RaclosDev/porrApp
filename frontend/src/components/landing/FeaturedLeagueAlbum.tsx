import { Link } from 'react-router-dom';
import MarkerHeading from './MarkerHeading';
import Reveal from './Reveal';
import { revealStyle } from './motion';
import StickerCard from '../StickerCard';
import { useLandingData } from '../../hooks/useLandingData';

const FAN_ANGLES = [-8, -3, 0, 3, 8];

/**
 * Los cromos de los primeros de la liga pública destacada (la porra del Mundial) y el campeón más
 * elegido en sus cuadros. Vive en la página del Mundial: es donde esa clasificación tiene sentido.
 */
export default function FeaturedLeagueAlbum() {
  const { leaders, leagueName, champion, loading, error } = useLandingData();
  const leagueLabel = leagueName ?? 'la liga pública';

  return (
    <section className="max-w-200 mx-auto mt-14" aria-labelledby="featured-league-title">
      <MarkerHeading
        id="featured-league-title"
        text={`Los cromos de ${leagueLabel}`}
        className="fam-h2"
      />
      {leaders.length === 0 && loading && !error ? (
        // Mismo alto que el álbum: al llegar los cromos la página no crece de golpe.
        <div className="landing-sticker-album-slot mt-10" aria-hidden="true" />
      ) : null}
      {leaders.length === 0 && (error || !loading) ? (
        <p className="text-(--fam-muted) text-sm text-center mt-10" role="status">
          {error
            ? 'La clasificación no responde ahora mismo.'
            : `Todavía no hay cuadros en ${leagueLabel}.`}
        </p>
      ) : null}
      {leaders.length > 0 ? (
        <Reveal
          as="ul"
          group
          className="landing-sticker-album mt-10 list-none"
          aria-label={`Cromos de ${leagueLabel}`}
        >
          {leaders.map((row, index) => (
            <li
              key={row.userId ?? row.name}
              style={revealStyle({
                '--from-y': '60px',
                '--dur': '0.6s',
                '--i': index,
                '--rot': `${FAN_ANGLES[index] ?? 0}deg`,
              })}
              className="reveal lg:-ml-6 lg:first:ml-0"
            >
              <StickerCard leader={row} zoomable />
            </li>
          ))}
        </Reveal>
      ) : null}
      <Reveal className="mt-10 flex flex-wrap items-center justify-center gap-6">
        {champion ? (
          <span className="ink-stamp ink-stamp-paper">
            {champion.team} campeona en {champion.count} de {champion.total} cuadros
          </span>
        ) : null}
        <Link to="/demo" className="landing-link">
          Ver la clasificación completa
        </Link>
      </Reveal>
    </section>
  );
}
