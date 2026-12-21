import type { SportChoice } from './draft/competitions';
import football from '../../assets/sports/football.svg';
import tennis from '../../assets/sports/tennis.svg';
import formulaOne from '../../assets/sports/formula-1.svg';
import basketball from '../../assets/sports/basketball.svg';
import americanFootball from '../../assets/sports/american-football.svg';
import mma from '../../assets/sports/mma.svg';
import esports from '../../assets/sports/esports.svg';
import other from '../../assets/sports/other.svg';
import porra from '../../assets/sports/porra.svg';
import poker from '../../assets/sports/poker.svg';
import board from '../../assets/sports/board.svg';

/**
 * Ilustraciones de Crear liga: los emoji de Noto (Google, Apache 2.0; ver assets/sports/README.md),
 * los mismos que se ven en Android. Decorativas: el nombre va escrito al lado.
 */
const SPORT_ART: Record<SportChoice, string> = {
  FOOTBALL: football,
  BASKETBALL: basketball,
  TENNIS: tennis,
  FORMULA_1: formulaOne,
  AMERICAN_FOOTBALL: americanFootball,
  MMA: mma,
  LEAGUE_OF_LEGENDS: esports,
  OTHER: other,
};

export type LeagueKind = 'porra' | 'poker' | 'board';

const KIND_ART: Record<LeagueKind, string> = { porra, poker, board };

function Art({ src, size }: { src: string; size: number }) {
  return (
    <img
      className="create-league-art"
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
    />
  );
}

export function SportArt({ sport, size = 48 }: { sport: SportChoice; size?: number }) {
  return <Art src={SPORT_ART[sport]} size={size} />;
}

export function KindArt({ kind, size = 48 }: { kind: LeagueKind; size?: number }) {
  return <Art src={KIND_ART[kind]} size={size} />;
}
