import { useActiveLeague } from '../../context/leagueData';
import { CompetitionTable } from '../../pages/LeagueStandings';
import { hasLeaguePhase, knockoutDrawPendingText } from '../../utils/knockoutDrawPending';

/**
 * Unas eliminatorias sorteadas ronda a ronda aún sin cruces: cuándo empiezan y, si van tras una fase de
 * liga (Champions), cómo va su tabla, para que la liga no se quede en blanco hasta febrero. En una
 * temporada completa la tabla ya tiene su pestaña en «Resultados».
 */
export default function KnockoutDrawPending({ externalId }: { externalId: string | null }) {
  const { leagueKind } = useActiveLeague();
  const showTable = hasLeaguePhase(externalId) && leagueKind !== 'season';
  const text = knockoutDrawPendingText(externalId);
  return (
    <>
      <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">{text}</p>
      {showTable && (
        <div className="mt-5">
          <CompetitionTable />
        </div>
      )}
    </>
  );
}
