import { useActiveLeague } from '../../context/leagueData';
import { CompetitionTable } from '../../pages/LeagueStandings';
import { hasLeaguePhase, knockoutDrawPendingText } from '../../utils/knockoutDrawPending';

/**
 * Unas eliminatorias sorteadas ronda a ronda aún sin cruces: cuándo empiezan y, si van tras una fase de
 * liga (Champions), cómo va su tabla, para que la liga no se quede en blanco hasta febrero. En una
 * temporada completa la tabla ya tiene su pestaña en «Resultados».
 */
export default function KnockoutDrawPending({
  externalId,
  withTable = false,
}: {
  externalId: string | null;
  /** «Resultados» enseña la tabla; «Mi porra» se queda en la fecha, para no repetirla. */
  withTable?: boolean;
}) {
  const { leagueKind } = useActiveLeague();
  const showTable = withTable && hasLeaguePhase(externalId) && leagueKind !== 'season';
  const text = knockoutDrawPendingText(externalId);
  return (
    <>
      <p className="m-0 p-5 text-center text-muted">{text}</p>
      {showTable && (
        <div className="mt-5">
          <CompetitionTable />
        </div>
      )}
    </>
  );
}
