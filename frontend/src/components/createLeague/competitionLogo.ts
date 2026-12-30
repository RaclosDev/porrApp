import type { Competition } from '../../types/api';

/**
 * Logos de ESPN, el proveedor de los partidos, por `externalId`: así los logos de las marcas se sirven
 * desde su CDN, como los escudos, y no desde el nuestro. Las rutas cuelgan de `/i/` y su variante oscura
 * cambia `500` por `500-dark` (la F1 y la UFC no la tienen). `plate`: la oscura es la misma, de letras oscuras, y
 * va sobre una placa clara.
 */
const ESPN_LOGOS: Record<string, { path: string; dark: boolean; plate?: boolean }> = {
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
  'mex.1': { path: 'leaguelogos/soccer/500/22.png', dark: true, plate: true },
  'usa.1': { path: 'leaguelogos/soccer/500/19.png', dark: true },
  'arg.1': { path: 'leaguelogos/soccer/500/1.png', dark: true },
  'bra.1': { path: 'leaguelogos/soccer/500/85.png', dark: true },
  'col.1': { path: 'leaguelogos/soccer/500/1543.png', dark: true },
  'chi.1': { path: 'leaguelogos/soccer/500/86.png', dark: true },
  'per.1': { path: 'leaguelogos/soccer/500/1813.png', dark: true, plate: true },
  'ecu.1': { path: 'leaguelogos/soccer/500/1944.png', dark: true },
  'uru.1': { path: 'leaguelogos/soccer/500/1592.png', dark: true, plate: true },
  'par.1': { path: 'leaguelogos/soccer/500/1892.png', dark: true },
  'bol.1': { path: 'leaguelogos/soccer/500/1949.png', dark: true },
  'ven.1': { path: 'leaguelogos/soccer/500/1947.png', dark: true },
  'crc.1': { path: 'leaguelogos/soccer/500/2245.png', dark: true },
  'gua.1': { path: 'leaguelogos/soccer/500/2248.png', dark: true },
  'hon.1': { path: 'leaguelogos/soccer/500/2247.png', dark: true },
  'slv.1': { path: 'leaguelogos/soccer/500/2244.png', dark: true },
  'conmebol.sudamericana': { path: 'leaguelogos/soccer/500/1208.png', dark: true },
  'concacaf.champions': { path: 'leaguelogos/soccer/500/2298.png', dark: true, plate: true },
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
): { light: string; dark: string; plate: boolean } | null {
  const espn = competition.externalId ? ESPN_LOGOS[competition.externalId] : undefined;
  if (!espn) return null;
  return {
    light: espnUrl(espn.path),
    dark: espnUrl(espn.dark ? espn.path.replace('/500/', '/500-dark/') : espn.path),
    plate: espn.plate ?? false,
  };
}
