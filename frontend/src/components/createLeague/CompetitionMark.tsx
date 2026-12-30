import { useState } from 'react';
import type { Competition } from '../../types/api';
import { competitionLogo } from './competitionLogo';
import { competitionSport } from './draft/competitions';
import { SportArt } from './SportArt';

/**
 * Logo de la competición delante de su nombre; si no hay o no carga, el icono del deporte. Decorativo:
 * el nombre va escrito al lado. Las dos variantes del logo se alternan con el tema por CSS.
 */
export default function CompetitionMark({
  competition,
}: {
  competition: Pick<Competition, 'externalId' | 'sport'>;
}) {
  const [failed, setFailed] = useState(false);
  const logo = competitionLogo(competition);
  if (!logo || failed) {
    return (
      <span className="create-league-option-mark">
        <SportArt sport={competitionSport(competition)} size={28} />
      </span>
    );
  }
  const onError = () => setFailed(true);
  return (
    <span className={`create-league-option-mark${logo.plate ? ' has-plate' : ''}`}>
      <img
        className="is-light"
        src={logo.light}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        onError={onError}
      />
      <img
        className="is-dark"
        src={logo.dark}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        onError={onError}
      />
    </span>
  );
}
