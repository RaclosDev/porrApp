import { upcomingTournamentDate } from './pokerFormat';

/** Fecha del torneo en la pared y, debajo, su hora si se ha dicho. */
export default function PokerWhen({ date, time }: { date: string; time?: string | null }) {
  return (
    <>
      {upcomingTournamentDate(date)}
      {time && (
        <span className="poker-when-time">
          <span className="sr-only">, a las </span>
          {time}
        </span>
      )}
    </>
  );
}
