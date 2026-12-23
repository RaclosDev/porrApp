import { readLeagueHint } from '../../services/leagueKindHint';
import { safeLocal } from '../../services/safeStorage';

/** Si falla no pasa nada: la pantalla lo vuelve a pedir al abrirse. */
const ignore = () => undefined;

/** Descarga por adelantado el código de una página al pasar el ratón por su enlace o apoyar el dedo. */
export const prefetchRoute = (path: string) => {
  switch (path) {
    case '/ranking':
      import('../../pages/Leaderboard').catch(ignore);
      if (readLeagueHint(safeLocal.getItem('activeGroupId') ?? '') === 'scoreboard') {
        import('../../pages/BoardRanking').catch(ignore);
      }
      break;
    case '/jornadas':
      import('../../pages/MatchdayPredictor').catch(ignore);
      break;
    case '/tabla':
      import('../../pages/LeagueStandings').catch(ignore);
      break;
    case '/radar':
      import('../../pages/Radar').catch(ignore);
      break;
    case '/bracket':
      import('../../pages/OfficialBracket').catch(ignore);
      break;
    case '/grupos':
      import('../../pages/Home').catch(ignore);
      break;
    case '/search':
      import('../../pages/Search').catch(ignore);
      break;
    case '/stats':
      import('../../pages/Stats').catch(ignore);
      break;
    case '/mis-ligas':
      import('../../pages/GroupsDashboard').catch(ignore);
      break;
    case '/crear-liga':
      import('../../pages/CreateLeague').catch(ignore);
      break;
  }
};
