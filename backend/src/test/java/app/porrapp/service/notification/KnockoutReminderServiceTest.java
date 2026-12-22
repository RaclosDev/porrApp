package app.porrapp.service.notification;

import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.service.prediction.DrawnKnockout;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Avisos de eliminatorias sorteadas a punto de cerrar: series de la NBA y cruces de fútbol. */
class KnockoutReminderServiceTest {
    private static final Instant START = AppTime.fromLocal(LocalDateTime.of(2027, 4, 18, 19, 0));

    private final Competition nba = Competition.builder().id(9L).name("NBA")
            .externalId(Competition.NBA_EXTERNAL_ID).formatType("TOURNAMENT").build();
    private final List<Match> fixtures = new ArrayList<>();
    private long nextId = 1;

    private void series(String home, String away, Instant first) {
        Team homeTeam = Team.builder().id(nextId * 100).name(home).build();
        Team awayTeam = Team.builder().id(nextId * 100 + 1).name(away).build();
        for (int game = 0; game < 4; game++) {
            fixtures.add(Match.builder().id(nextId++).competition(nba).round("r16").homeTeam(homeTeam).awayTeam(awayTeam)
                    .matchDate(first.plus(2L * game, ChronoUnit.DAYS)).finished(false)
                    .status(MatchStatusNormalized.SCHEDULED).build());
        }
    }

    private Edition edition(PredictionLockMode mode, int offset) {
        return Edition.builder().id(1L).competition(nba).poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(mode)
                .lockOffsetMinutes(offset).createdAt(START.minus(30, ChronoUnit.DAYS)).build();
    }

    private static KnockoutReminderService service(MatchReminderSentRepository reminders, ReminderDelivery delivery) {
        return new KnockoutReminderService(null, null, null, null, reminders, delivery);
    }

    @Test
    @DisplayName("Lo entregado se guarda con su canal; lo que no sale se reintenta")
    void savesWhatWasDeliveredWithItsChannel() {
        series("Cavaliers", "Heat", START);
        var tie = DrawnKnockout.rounds(edition(PredictionLockMode.PER_MATCH, 0), fixtures).get(0).ties().get(0);
        var reminders = mock(MatchReminderSentRepository.class);
        var delivery = mock(ReminderDelivery.class);
        var service = spy(service(reminders, delivery));
        var league = League.builder().id(7L).name("NBA").build();
        Instant now = START.minusSeconds(600);
        doReturn(List.of(new KnockoutReminderService.Pending(1L, league, tie, START, true),
                new KnockoutReminderService.Pending(2L, league, tie, START, true)))
                .when(service).findPending(now);
        when(delivery.devicesOf(any())).thenReturn(Map.of());
        when(delivery.deliver(eq(1L), any(), any(), eq(600), eq(now))).thenReturn(ReminderDelivery.Outcome.EMAILED);
        when(delivery.deliver(eq(2L), any(), any(), eq(600), eq(now))).thenReturn(ReminderDelivery.Outcome.NONE);

        assertEquals(1, service.sendReminders(now));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<MatchReminderSent>> saved = ArgumentCaptor.forClass(Collection.class);
        verify(reminders).saveAll(saved.capture());
        MatchReminderSent sent = saved.getValue().iterator().next();
        assertEquals(1L, sent.getId().getUserId());
        assertEquals(MatchReminderSent.EMAIL, sent.getChannel());
    }

    @Test
    @DisplayName("Avisa de cada serie que cierra en la próxima hora, con su margen de cierre")
    void dueSeriesWithinTheHour() {
        series("Cavaliers", "Heat", START);
        series("Celtics", "Magic", START.plus(1, ChronoUnit.DAYS));
        Edition edition = edition(PredictionLockMode.PER_MATCH, 30);
        List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(edition, fixtures);

        var due = KnockoutReminderService.dueTies(edition, rounds, START.minus(80, ChronoUnit.MINUTES),
                START.minus(20, ChronoUnit.MINUTES));

        assertEquals(1, due.size());
        assertEquals("Cavaliers", due.get(0).tie().home().getName());
        assertEquals(START.minus(30, ChronoUnit.MINUTES), due.get(0).lockAt());
        // Ya cerrada: no se avisa.
        assertTrue(KnockoutReminderService.dueTies(edition, rounds, START.minus(10, ChronoUnit.MINUTES),
                START.plus(50, ChronoUnit.MINUTES)).isEmpty());
    }

    @Test
    @DisplayName("Una serie que cierra de madrugada se recuerda la noche anterior, no de madrugada")
    void earlyHoursAreRemindedTheEveningBefore() {
        Instant start = AppTime.fromLocal(LocalDateTime.of(2027, 4, 19, 1, 0));
        series("Cavaliers", "Heat", start);
        var league = League.builder().id(7L).name("NBA").build();
        var edition = edition(PredictionLockMode.PER_MATCH, 0);
        edition.setLeague(league);
        var editions = mock(app.porrapp.repository.EditionRepository.class);
        var matches = mock(app.porrapp.repository.MatchRepository.class);
        var memberships = mock(app.porrapp.repository.MembershipRepository.class);
        var user = app.porrapp.model.UserAccount.builder().id(1L).matchRemindersEnabled(true).build();
        when(editions.findActiveByPoolFormat(PoolFormat.KNOCKOUTS_ONLY)).thenReturn(List.of(edition));
        when(matches.findByCompetitionId(9L)).thenReturn(fixtures);
        when(memberships.findByLeagueId(7L)).thenReturn(List.of(
                app.porrapp.model.Membership.builder().user(user).league(league).build()));
        var service = new KnockoutReminderService(editions, matches, memberships,
                mock(app.porrapp.repository.PredictionRepository.class), mock(MatchReminderSentRepository.class), null);

        assertTrue(service.findPending(start.minus(5, ChronoUnit.HOURS)).isEmpty());
        assertEquals(1, service.findPending(start.minus(4, ChronoUnit.HOURS)).size());
        assertTrue(service.findPending(start.minus(1, ChronoUnit.HOURS)).isEmpty());
    }

    @Test
    @DisplayName("Con cierre por rondas, todas las eliminatorias de la ronda cierran con la primera")
    void perRoundLocksAllTiesTogether() {
        series("Cavaliers", "Heat", START);
        series("Celtics", "Magic", START.plus(1, ChronoUnit.DAYS));
        Edition edition = edition(PredictionLockMode.PER_ROUND, 0);

        var due = KnockoutReminderService.dueTies(edition, DrawnKnockout.rounds(edition, fixtures),
                START.minus(1, ChronoUnit.HOURS), START);

        assertEquals(2, due.size());
    }

    @Test
    @DisplayName("El aviso nombra la eliminatoria o cuenta las pendientes y lleva a la predicción de la liga")
    void message() {
        series("Cavaliers", "Heat", START);
        series("Celtics", "Magic", START);
        var ties = DrawnKnockout.rounds(edition(PredictionLockMode.PER_MATCH, 0), fixtures).get(0).ties();
        League league = League.builder().id(7L).name("Los del parque").build();
        KnockoutReminderService service = service(null, null);

        PushMessage one = service.message(List.of(
                new KnockoutReminderService.Pending(1L, league, ties.get(0), START, true)), START, START);
        PushMessage series = service.message(List.of(
                new KnockoutReminderService.Pending(1L, league, ties.get(0), START, true),
                new KnockoutReminderService.Pending(1L, league, ties.get(1), START, true)), START, START);
        PushMessage football = service.message(List.of(
                new KnockoutReminderService.Pending(1L, league, ties.get(0), START, false),
                new KnockoutReminderService.Pending(1L, league, ties.get(1), START, false)), START, START);

        assertEquals("Te falta predecir Cavaliers – Heat", one.title());
        assertEquals("/prediction?group=7", one.url());
        assertEquals("Te faltan 2 series por predecir", series.title());
        assertTrue(series.body().startsWith("Los del parque"));
        assertEquals("Te faltan 2 eliminatorias por predecir", football.title());
    }
}
