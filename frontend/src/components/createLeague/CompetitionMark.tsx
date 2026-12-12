import { useState } from 'react';
import type { Competition } from '../../types/api';
import { competitionSport } from './leagueDraft';
import { SportArt } from './SportArt';

/**
 * Logos de ESPN, el proveedor de los partidos, por `externalId`: así los logos de las marcas se sirven
 * desde su CDN, como los escudos, y no desde el nuestro. Las rutas cuelgan de `/i/` y su variante oscura
 * cambia `500` por `500-dark` (la F1 y la UFC no la tienen).
 */
const ESPN_LOGOS: Record<string, { path: string; dark: boolean }> = {
  'fifa.world': { path: 'leaguelogos/soccer/500/4.png', dark: true },
  'esp.1': { path: 'leaguelogos/soccer/500/15.png', dark: true },
  'eng.1': { path: 'leaguelogos/soccer/500/23.png', dark: true },
  'ita.1': { path: 'leaguelogos/soccer/500/12.png', dark: true },
  'ger.1': { path: 'leaguelogos/soccer/500/10.png', dark: true },
  'fra.1': { path: 'leaguelogos/soccer/500/9.png', dark: true },
  'esp.copa_del_rey': { path: 'leaguelogos/soccer/500/80.png', dark: true },
  'uefa.champions': { path: 'leaguelogos/soccer/500/2.png', dark: true },
  'uefa.europa': { path: 'leaguelogos/soccer/500/2310.png', dark: true },
  'uefa.europa.conf': { path: 'leaguelogos/soccer/500/20296.png', dark: true },
  'conmebol.libertadores': { path: 'leaguelogos/soccer/500/58.png', dark: true },
  'mex.1': { path: 'leaguelogos/soccer/500/22.png', dark: true },
  'usa.1': { path: 'leaguelogos/soccer/500/19.png', dark: true },
  nfl: { path: 'teamlogos/leagues/500/nfl.png', dark: true },
  nba: { path: 'teamlogos/leagues/500/nba.png', dark: true },
  'nba.regular': { path: 'teamlogos/leagues/500/nba.png', dark: true },
  f1: { path: 'teamlogos/leagues/500/f1.png', dark: false },
  'mma.ufc': { path: 'teamlogos/leagues/500/ufc.png', dark: false },
};

/** Lado pedido al redimensionador de ESPN: el logo se pinta a 28 px, y así cubre pantallas 2x. */
const LOGO_PX = 64;

const espnUrl = (path: string) =>
  `https://a.espncdn.com/combiner/i?img=/i/${path}&w=${LOGO_PX}&h=${LOGO_PX}&transparent=true`;

/**
 * Logo de la competición en ESPN, para fondo claro y para fondo oscuro; null si no tiene (el tenis, el
 * LoL), y entonces va el icono del deporte.
 */
export function competitionLogo(
  competition: Pick<Competition, 'externalId'>,
): { light: string; dark: string } | null {
  const espn = competition.externalId ? ESPN_LOGOS[competition.externalId] : undefined;
  if (!espn) return null;
  return {
    light: espnUrl(espn.path),
    dark: espnUrl(espn.dark ? espn.path.replace('/500/', '/500-dark/') : espn.path),
  };
}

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
    <span className="create-league-option-mark">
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
