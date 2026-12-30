package app.porrapp.service.notification;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.service.prediction.DrawnKnockout;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Aviso de que ya se puede pronosticar una ronda recién sorteada. */
class KnockoutDrawNotifierTest {
    /** Ida de los octavos de la Champions: martes 9 de marzo de 2027, 21:00 en Madrid. */
    private static final Instant FIRST_LEG = AppTime.fromLocal(LocalDateTime.of(2027, 3, 9, 21, 0));
    private static final Instant NOW = FIRST_LEG.minus(10, ChronoUnit.DAYS);

    private final Competition champions = Competition.builder().id(5L).name("UEFA Champions League")
            .externalId("uefa.champions").formatType("LEAGUE").build();
    private final League league = League.builder().id(7L).name("Los del parque").build();
    private final UserAccount ana = UserAccount.builder().id(1L).matchRemindersEnabled(true).build();
    private final UserAccount luis = UserAccount.builder().id(2L).matchRemindersEnabled(true).build();
    private final List<Match> fixtures = new ArrayList<>();
    private long nextId = 1;

    private final EditionRepository editions = mock(EditionRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final MatchReminderSentRepository reminders = mock(MatchReminderSentRepository.class);
    private final KnockoutReminderService knockouts = mock(KnockoutReminderService.class);
    private final ReminderDelivery delivery = mock(ReminderDelivery.class);
    private final KnockoutDrawNotifier notifier =
            new KnockoutDrawNotifier(editions, matches, reminders, knockouts, delivery);
    private Edition edition;

    @BeforeEach
    void setUp() {
        edition = Edition.builder().id(3L).league(league).competition(champions)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(PredictionLockMode.PER_ROUND).lockOffsetMinutes(0)
                .createdAt(NOW.minus(60, ChronoUnit.DAYS)).build();
        when(editions.findActiveByPoolFormat(PoolFormat.KNOCKOUTS_ONLY)).thenReturn(List.of(edition));
        when(matches.findByCompetitionId(5L)).thenReturn(fixtures);
        when(knockouts.remindedMembers(league)).thenReturn(List.of(ana, luis));
        when(knockouts.picks(edition)).thenReturn(Map.of());
        when(reminders.findKeysByMatchIdIn(any())).thenReturn(List.of());
        when(delivery.devicesOf(any())).thenReturn(Map.of());
    }

    /** Una ronda de {@code ties} cruces a ida y vuelta; con {@code drawn} falso, el último sigue sin rival. */
    private void round(String key, int ties, boolean drawn) {
        for (int tie = 0; tie < ties; tie++) {
            Team home = Team.builder().id(nextId * 100).name("Local " + nextId).build();
            Team away = !drawn && tie == ties - 1 ? Team.builder().id(-1L).name(Team.PLACEHOLDER_NAME).build()
                    : Team.builder().id(nextId * 100 + 1).name("Visitante " + nextId).build();
            for (int leg = 0; leg < 2; leg++) {
                fixtures.add(Match.builder().id(nextId++).competition(champions).round(key)
                        .homeTeam(leg == 0 ? home : away).awayTeam(leg == 0 ? away : home)
                        .matchDate(FIRST_LEG.plus(tie % 2 + 7L * leg, ChronoUnit.DAYS)).finished(false)
                        .status(MatchStatusNormalized.SCHEDULED).build());
            }
        }
    }

    @Test
    @DisplayName("Con todos los cruces sorteados avisa una vez a cada miembro, con la hora de cierre")
    void announcesAFullyDrawnRoundOnce() {
        round("r16", 8, true);
        when(delivery.deliver(anyLong(), any(), any(), anyInt(), eq(NOW))).thenReturn(ReminderDelivery.Outcome.SENT);

        assertEquals(2, notifier.sendNotices(NOW));

        ArgumentCaptor<PushMessage> message = ArgumentCaptor.forClass(PushMessage.class);
        verify(delivery).deliver(eq(1L), any(), message.capture(), anyInt(), eq(NOW));
        assertEquals("Octavos: ya están los cruces", message.getValue().title());
        assertEquals("Los del parque · elige quién pasa antes del martes 9 a las 21:00", message.getValue().body());
        assertEquals("/prediction?group=7", message.getValue().url());
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<MatchReminderSent>> saved = ArgumentCaptor.forClass(Collection.class);
        verify(reminders, times(2)).saveAll(saved.capture());
        assertEquals(KnockoutDrawNotifier.KIND, saved.getValue().iterator().next().getId().getKind());
    }

    @Test
    @DisplayName("No avisa de una ronda a medio sortear, ni a quien ya recibió el aviso o la completó")
    void skipsPartialRoundsAndPeopleAlreadyDone() {
        round("r16", 8, false);
        assertTrue(notifier.findPending(NOW).isEmpty(), "falta un cruce por conocer");

        fixtures.clear();
        round("r16", 8, true);
        Long firstMatch = fixtures.get(0).getId();
        when(reminders.findKeysByMatchIdIn(any())).thenReturn(List.of(
                new MatchReminderSent.Key(1L, firstMatch, KnockoutDrawNotifier.KIND)));
        PredictionDataDTO complete = new PredictionDataDTO();
        complete.setCustomRounds(List.of(Arrays.asList("a", "b", "c", "d", "e", "f", "g", "h")));
        when(knockouts.picks(edition)).thenReturn(Map.of(2L, complete));

        assertTrue(notifier.findPending(NOW).isEmpty(), "Ana ya tiene el aviso y Luis ya ha elegido todo");
    }

    @Test
    @DisplayName("Sin margen hasta el cierre, o en una liga recién creada, no avisa")
    void needsTimeBeforeTheLockAndAnOldEnoughLeague() {
        round("r16", 8, true);

        assertTrue(notifier.findPending(FIRST_LEG.minus(2, ChronoUnit.HOURS)).isEmpty(),
                "a dos horas del cierre ya basta el recordatorio");
        edition.setCreatedAt(NOW.minus(10, ChronoUnit.MINUTES));
        assertTrue(notifier.findPending(NOW).isEmpty(), "quien acaba de crear la liga ya ve la ronda");
    }

    @Test
    @DisplayName("En la NBA espera a conocer todas las series de la ronda")
    void nbaWaitsForEverySeries() {
        Competition nba = Competition.builder().id(9L).externalId(Competition.NBA_EXTERNAL_ID)
                .formatType("TOURNAMENT").build();
        Edition nbaEdition = Edition.builder().id(4L).league(league).competition(nba)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(PredictionLockMode.PER_MATCH).lockOffsetMinutes(0)
                .createdAt(NOW.minus(60, ChronoUnit.DAYS)).build();
        List<Match> games = new ArrayList<>();
        for (int series = 0; series < 3; series++) {
            Team home = Team.builder().id(500L + series).name("H" + series).build();
            Team away = Team.builder().id(600L + series).name("A" + series).build();
            games.add(Match.builder().id(900L + series).competition(nba).round("r16").homeTeam(home).awayTeam(away)
                    .matchDate(FIRST_LEG).finished(false).build());
        }
        List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(nbaEdition, games);

        assertTrue(rounds.get(0).drawn(), "cada serie se puede pronosticar por su cuenta");
        assertTrue(KnockoutDrawNotifier.openRounds(nbaEdition, rounds, NOW).isEmpty(), "faltan 5 series");
    }

    @Test
    @DisplayName("La final habla de finalistas y varias ligas se juntan en un aviso")
    void finalAndSeveralLeagues() {
        League other = League.builder().id(8L).name("Oficina").build();
        PushMessage message = notifier.message(List.of(
                new KnockoutDrawNotifier.Pending(1L, league, "final", false, 1L, FIRST_LEG, app.porrapp.util.AppTime.ZONE),
                new KnockoutDrawNotifier.Pending(1L, other, "final", false, 1L, FIRST_LEG.plusSeconds(60),
                        app.porrapp.util.AppTime.ZONE)));

        assertEquals("Final: ya están los finalistas", message.title());
        assertTrue(message.body().startsWith("En 2 ligas"));
        assertEquals("/prediction?group=7", message.url());
    }
}
