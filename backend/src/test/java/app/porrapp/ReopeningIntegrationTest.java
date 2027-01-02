package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LockClosing;
import app.porrapp.dto.MatchChangeEffect;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeaguePrizesService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.prediction.MatchReopenedEvent;
import app.porrapp.service.prediction.PredictionService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Quien administra no puede ver las predicciones cerradas y volver a abrir el plazo para cambiar la suya. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
@RecordApplicationEvents
class ReopeningIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private CustomCompetitionService custom;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private PredictionService predictionService;
    @Autowired private app.porrapp.service.league.LeagueSummaryService summaries;
    @Autowired private LeaguePrizesService prizes;
    @Autowired private app.porrapp.service.notification.KnockoutReminderService reminders;
    @Autowired private app.porrapp.repository.MatchReminderSentRepository remindersSent;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private EditionRepository editions;
    @Autowired private UserAccountRepository users;
    @Autowired private ApplicationEvents events;

    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
    private UserAccount admin;
    private UserAccount member;

    @BeforeEach
    void people() {
        admin = user();
        member = user();
    }

    @Test
    @DisplayName("Mover la fecha reabre el partido, pero quien la mueve se queda con su predicción y se avisa")
    void movingAClosedMatchFreezesTheMoversPrediction() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        Long match = customMatch(league, "Uno", "Dos", "Jornada 1");
        predict(admin, league, match, "X");
        predict(member, league, match, "1");

        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), Instant.now().minus(1, ChronoUnit.HOURS));
        assertThatThrownBy(() -> predict(member, league, match, "2")).isInstanceOf(BusinessException.class);
        assertThat(events.stream(MatchReopenedEvent.class)).isEmpty();
        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), tomorrow);

        assertThatThrownBy(() -> predict(admin, league, match, "1"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("Moviste la fecha");
        assertThat(fixture(admin, league, match).isLocked()).isTrue();
        assertThat(fixture(admin, league, match).getPredSign()).isEqualTo("X");
        predict(member, league, match, "2");
        assertThat(fixture(member, league, match).getPredSign()).isEqualTo("2");
        assertThat(events.stream(MatchReopenedEvent.class))
                .containsExactly(new MatchReopenedEvent(league.getId(), match, admin.getId()));
    }

    @Test
    @DisplayName("Cambiar de día un partido aún abierto no congela nada")
    void movingAnOpenMatchChangesNothing() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        Long match = customMatch(league, "Uno", "Dos", "Jornada 1");
        predict(admin, league, match, "X");

        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), tomorrow.plus(3, ChronoUnit.DAYS));

        predict(admin, league, match, "1");
        assertThat(events.stream(MatchReopenedEvent.class)).isEmpty();
    }

    @Test
    @DisplayName("Con cierre por jornadas, mover o quitar el primer partido tampoco abre los demás a quien lo hace")
    void theRestOfTheRoundIsProtectedToo() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_ROUND, 0, null);
        Long first = customMatch(league, "Uno", "Dos", "Jornada 1");
        Long second = customMatch(league, "Tres", "Cuatro", "Jornada 1");
        predict(member, league, second, "1");

        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), Instant.now().minus(1, ChronoUnit.HOURS));
        assertThatThrownBy(() -> custom.deleteMatch(league.getId(), first, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class).hasMessageContaining("ya cerradas");
        assertThat(matches.existsById(first)).isTrue();

        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), tomorrow);
        assertThatThrownBy(() -> predict(admin, league, second, "1")).isInstanceOf(BusinessException.class);
        predict(member, league, second, "2");
    }

    @Test
    @DisplayName("En un cuadro propio, el cruce movido se queda cerrado para quien lo mueve")
    void movingABracketMatchFreezesThatPick() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_MATCH, 0, null);
        Long first = customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");
        bracket(admin, league, "Uno", "Tres");
        bracket(member, league, "Uno", "Tres");

        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), Instant.now().minus(1, ChronoUnit.HOURS));
        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), tomorrow);

        assertThatThrownBy(() -> bracket(admin, league, "Dos", "Tres")).isInstanceOf(BusinessException.class);
        bracket(admin, league, "Uno", "Cuatro");
        bracket(member, league, "Dos", "Tres");
        assertThat(custom.lockState(league.getId(), admin.getGoogleEmail()).pickLocked(0, 0)).isTrue();
        assertThat(custom.lockState(league.getId(), member.getGoogleEmail()).pickLocked(0, 0)).isFalse();
        assertThat(events.stream(MatchReopenedEvent.class)).hasSize(1);
    }

    @Test
    @DisplayName("Antes de mover un cruce o quitar su resultado se sabe qué cierra o reabre, sin guardar nada; después, por qué está cerrado")
    void theMoverIsToldBeforeAndAfter() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        String email = admin.getGoogleEmail();
        Long tie = customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");
        Instant past = Instant.now().minus(1, ChronoUnit.HOURS);
        assertThat(effect(league, tie, past)).isEqualTo(MatchChangeEffect.NONE);
        bracket(member, league, "Uno", "Tres");

        // Primer partido, el cierre de serie: la fecha cierra todo el cuadro.
        assertThat(effect(league, tie, past)).isEqualTo(new MatchChangeEffect(true, false));
        assertThat(effect(league, tie, tomorrow.plus(2, ChronoUnit.DAYS))).isEqualTo(MatchChangeEffect.NONE);
        assertThat(matches.findById(tie).orElseThrow().getMatchDate()).isEqualTo(tomorrow);
        assertThat(custom.lockState(league.getId(), email).anyLocked()).isFalse();
        assertThatThrownBy(() -> custom.matchChangeEffect(league.getId(), tie, member.getGoogleEmail(), false, past))
                .isInstanceOf(BusinessException.class);

        custom.setMatchDate(league.getId(), tie, email, past);
        assertThat(custom.lockState(league.getId(), email).ownMove()).isFalse();
        assertThat(effect(league, tie, tomorrow)).isEqualTo(new MatchChangeEffect(false, true));
        custom.setMatchDate(league.getId(), tie, email, tomorrow);
        assertThat(custom.lockState(league.getId(), email).ownMove()).isTrue();
        assertThat(custom.lockState(league.getId(), member.getGoogleEmail()).ownMove()).isFalse();
        // Ya no tiene nada que perder y a los demás no les cambia nada: no se pregunta.
        assertThat(effect(league, tie, tomorrow.plus(2, ChronoUnit.DAYS))).isEqualTo(MatchChangeEffect.NONE);
    }

    @Test
    @DisplayName("Antes de añadir un partido o poner un resultado se sabe si cierra predicciones, sin guardar nada")
    void addingOrPlayingAMatchTellsWhatItCloses() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        String email = admin.getGoogleEmail();
        Long match = customMatch(league, "Uno", "Dos", "Jornada 1");
        // El margen deja el partido de las 23:00 a dos horas de cerrar: otro ese día a las 0:00 lo cierra ya.
        java.time.LocalDate day = AppTime.day(Instant.now()).plusDays(3);
        Instant late = day.atTime(23, 0).atZone(AppTime.ZONE).toInstant();
        custom.setMatchDate(league.getId(), match, email, late);
        custom.setLockConfig(league.getId(), email, PredictionLockMode.PER_DAY,
                (int) ChronoUnit.MINUTES.between(Instant.now().plus(2, ChronoUnit.HOURS), late), null);
        predict(member, league, match, "1");
        Long three = custom.addTeam(league.getId(), email, "Tres").getId();
        Long four = custom.addTeam(league.getId(), email, "Cuatro").getId();
        CustomMatchRequest early = new CustomMatchRequest(three, four, app.porrapp.util.AppTime.fromLocal(day.atStartOfDay()), null);

        assertThat(custom.newMatchEffect(league.getId(), email, early)).isEqualTo(new MatchChangeEffect(true, false));
        assertThat(custom.newMatchEffect(league.getId(), email, new CustomMatchRequest(three, four,
                app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.ofInstant(late.plus(2, ChronoUnit.DAYS), AppTime.ZONE)), null)))
                .isEqualTo(MatchChangeEffect.NONE);
        assertThat(custom.resultEffect(league.getId(), match, email)).isEqualTo(new MatchChangeEffect(true, false));

        assertThat(custom.matches(league.getId(), email)).hasSize(1);
        assertThat(matches.findById(match).orElseThrow().getFinished()).isNotEqualTo(true);
        predict(member, league, match, "2");
        assertThatThrownBy(() -> custom.newMatchEffect(league.getId(), member.getGoogleEmail(), early))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Con «Primer partido», añadir uno ya empezado avisa de que cierra todo el cuadro y no lo cierra")
    void addingAStartedMatchTellsItClosesTheBracket() {
        League league = customLeague(PoolFormat.FULL_BRACKET);
        String email = admin.getGoogleEmail();
        custom.setLockConfig(league.getId(), email, PredictionLockMode.FIRST_MATCH, 0, null);
        Long one = custom.addTeam(league.getId(), email, "Uno", "A").getId();
        Long two = custom.addTeam(league.getId(), email, "Dos", "A").getId();
        custom.addMatch(league.getId(), email, new CustomMatchRequest(one, two,
                app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.ofInstant(tomorrow, AppTime.ZONE)), "group"));
        PredictionDataDTO groups = new PredictionDataDTO();
        groups.setGroups(Map.of("A", List.of("Uno", "Dos")));
        groups.setCustomRounds(List.of());
        predictionService.createPrediction(member.getGoogleEmail(), "Grupos", groups, league.getId());

        assertThat(custom.newMatchEffect(league.getId(), email, new CustomMatchRequest(two, one,
                app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.ofInstant(tomorrow.minus(2, ChronoUnit.DAYS), AppTime.ZONE)), "group")))
                .isEqualTo(new MatchChangeEffect(true, false));
        assertThat(custom.lockState(league.getId(), email).anyLocked()).isFalse();
    }

    @Test
    @DisplayName("Al que movió un partido ya cerrado no se le cuenta como pendiente ni se le recuerda")
    void theMoverIsNotAskedForThatMatch() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        Long match = customMatch(league, "Uno", "Dos", "Jornada 1");
        UserAccount other = user();
        membershipService.join(league.getId(), other.getGoogleEmail());
        predict(member, league, match, "1");
        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), Instant.now().minus(1, ChronoUnit.HOURS));
        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), tomorrow);

        assertThat(pending(admin, league)).isZero();
        assertThat(pending(other, league)).isEqualTo(1);
        assertThat(fixture(admin, league, match).isOwnMove()).isTrue();
        assertThat(fixture(other, league, match).isOwnMove()).isFalse();
        assertThat(fixture(admin, league, match).getLockReason()).isEqualTo("Cerrado para ti: cambiaste este partido");
    }

    @Test
    @DisplayName("Con cierre por días, los demás partidos del día no dicen que los movió")
    void theOthersOfTheDayAreNotSaidToBeMoved() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        lock(league, PredictionLockMode.PER_ROUND, 0);
        Long first = customMatch(league, "Uno", "Dos", "Jornada 1");
        Long second = customMatch(league, "Tres", "Cuatro", "Jornada 1");
        predict(member, league, second, "1");
        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), Instant.now().minus(1, ChronoUnit.HOURS));
        custom.setMatchDate(league.getId(), first, admin.getGoogleEmail(), tomorrow);

        assertThat(fixture(admin, league, second).getLockReason())
                .isEqualTo("Cerrado para ti: cambiaste un partido de este día");
    }

    @Test
    @DisplayName("Quien movió un partido sabe también qué está cerrado para los demás")
    void theMoverKnowsTheSharedLock() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        String email = admin.getGoogleEmail();
        lock(league, PredictionLockMode.PER_MATCH, 0);
        Long tie = customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");
        bracket(member, league, "Uno", "Tres");
        custom.setMatchDate(league.getId(), tie, email, Instant.now().minus(1, ChronoUnit.HOURS));
        custom.setMatchDate(league.getId(), tie, email, tomorrow);

        assertThat(custom.lockState(league.getId(), email).pickLocked(0, 0)).isTrue();
        assertThat(custom.sharedLockState(league.getId(), email).pickLocked(0, 0)).isFalse();
    }

    @Test
    @DisplayName("Antes de cerrarse un torneo propio se recuerda a quien no ha enviado su porra, una vez y con margen")
    void theOwnBracketIsReminded() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");
        lock(league, PredictionLockMode.FIRST_MATCH, 120);
        bracket(member, league, "Uno", "Tres");
        Instant closes = tomorrow.minus(2, ChronoUnit.HOURS);

        assertThat(reminded(league, closes.minus(2, ChronoUnit.HOURS))).isEmpty();
        assertThat(reminded(league, closes.minus(30, ChronoUnit.MINUTES))).containsExactly(admin.getId());
        assertThat(reminded(league, closes.plus(1, ChronoUnit.MINUTES))).isEmpty();
    }

    @Test
    @DisplayName("Si después de avisar se aplaza el cierre, el nuevo también se recuerda, una vez")
    void aPostponedLockIsRemindedAgain() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        Long tie = customMatch(league, "Uno", "Dos", "bracket-1");
        lock(league, PredictionLockMode.FIRST_MATCH, 0);
        remindedAt(tie, tomorrow.minus(30, ChronoUnit.MINUTES));
        assertThat(reminded(league, tomorrow.minus(20, ChronoUnit.MINUTES))).containsExactly(member.getId());

        Instant later = tomorrow.plus(1, ChronoUnit.DAYS);
        custom.setMatchDate(league.getId(), tie, admin.getGoogleEmail(), later);
        assertThat(reminded(league, later.minus(30, ChronoUnit.MINUTES)))
                .containsExactlyInAnyOrder(admin.getId(), member.getId());
        remindedAt(tie, later.minus(30, ChronoUnit.MINUTES));
        assertThat(reminded(league, later.minus(20, ChronoUnit.MINUTES))).containsExactly(member.getId());
    }

    @Test
    @DisplayName("Mundial y Worlds: se recuerda la porra una hora antes, una vez, sin callar por el aviso del partido, y si se aplaza")
    void theOfficialBracketIsReminded() {
        for (String externalId : List.of("fifa.world", "lol.worlds")) {
            Competition competition = competitions.findByExternalId(externalId).orElseGet(() -> competitions.save(
                    Competition.builder().name(externalId).externalId(externalId).formatType("TOURNAMENT").build()));
            Match opening = officialMatch(competition, "r16", tomorrow.plus(3, ChronoUnit.HOURS));
            League league = leagueService.createLeague(new NewLeague("Oficial", admin.getGoogleEmail(), competition.getId(),
                    PoolFormat.KNOCKOUTS_ONLY, false, null, null));
            membershipService.join(league.getId(), member.getGoogleEmail());
            closeAt(league, tomorrow);

            assertThat(reminded(league, tomorrow.minus(2, ChronoUnit.HOURS))).isEmpty();
            assertThat(reminded(league, tomorrow.plus(1, ChronoUnit.MINUTES))).isEmpty();
            Instant now = tomorrow.minus(30, ChronoUnit.MINUTES);
            remindedAt(opening.getId(), now);
            assertThat(reminded(league, now)).as(externalId).containsExactlyInAnyOrder(admin.getId(), member.getId());

            remindersSent.save(new app.porrapp.model.MatchReminderSent(new app.porrapp.model.MatchReminderSent.Key(
                    admin.getId(), opening.getId(), app.porrapp.model.MatchReminderSent.bracket(league.getId())), now));
            assertThat(reminded(league, now)).containsExactly(member.getId());

            closeAt(league, tomorrow.plus(2, ChronoUnit.HOURS));
            assertThat(reminded(league, tomorrow.plus(90, ChronoUnit.MINUTES)))
                    .containsExactlyInAnyOrder(admin.getId(), member.getId());
        }
    }

    private void closeAt(League league, Instant at) {
        Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
        edition.setLockMode(PredictionLockMode.FIXED_DATE);
        edition.setLockDate(at);
        editions.save(edition);
    }

    private void remindedAt(Long match, Instant at) {
        remindersSent.save(new app.porrapp.model.MatchReminderSent(
                new app.porrapp.model.MatchReminderSent.Key(admin.getId(), match), at));
    }

    @SuppressWarnings("unchecked")
    private List<Long> reminded(League league, Instant now) {
        List<Object> pending = org.springframework.test.util.ReflectionTestUtils.invokeMethod(reminders, "findPending", now);
        return pending.stream().filter(one -> league.getId().equals(((League) org.springframework.test.util.ReflectionTestUtils
                        .invokeMethod(one, "league")).getId()))
                .map(one -> (Long) org.springframework.test.util.ReflectionTestUtils.invokeMethod(one, "userId")).toList();
    }

    private int pending(UserAccount user, League league) {
        return summaries.summaries(user.getGoogleEmail()).stream()
                .filter(one -> one.groupId().equals(league.getId())).findFirst().orElseThrow().pendingPredictions();
    }

    @Test
    @DisplayName("Quitar un resultado puesto antes de tiempo dice que reabre, en un cuadro y por jornadas")
    void clearingAResultTellsWhatItReopens() {
        for (PoolFormat format : List.of(PoolFormat.KNOCKOUTS_ONLY, PoolFormat.MATCH_DAY)) {
            League league = customLeague(format);
            String email = admin.getGoogleEmail();
            custom.setLockConfig(league.getId(), email, PredictionLockMode.PER_MATCH, 0, null);
            boolean ties = format == PoolFormat.KNOCKOUTS_ONLY;
            Long match = customMatch(league, "Uno", "Dos", ties ? "bracket-1" : "Jornada 1");
            if (ties) customMatch(league, "Tres", "Cuatro", "bracket-1");
            if (ties) bracket(member, league, "Uno", "Tres");
            else predict(member, league, match, "1");
            custom.setResult(league.getId(), match, email, new app.porrapp.dto.CustomResultRequest(2, 1, null));

            assertThat(custom.matchChangeEffect(league.getId(), match, email, true, null))
                    .isEqualTo(new MatchChangeEffect(false, true));
            assertThat(matches.findById(match).orElseThrow().getFinished()).isTrue();
            custom.clearResult(league.getId(), match, email);
            assertThat(custom.lockState(league.getId(), email).ownMove()).isEqualTo(ties);
        }
    }

    @Test
    @DisplayName("Caso 43: con el mismo cuadro propio en dos móviles, lo que cambió el otro se queda")
    void twoDevicesKeepEachOthersPicks() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_MATCH, 0, null);
        customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");
        bracket(member, league, "Uno", "Tres");
        bracket(member, league, "Dos", "Tres");

        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("Uno", "Cuatro"), List.of("Cuatro")));
        data.setChampion("Cuatro");
        data.setKnownRounds(List.of(List.of("Uno", "Tres"), List.of("Tres")));
        predictionService.createPrediction(member.getGoogleEmail(), "Cuadro", data, league.getId());

        PredictionDataDTO saved = predictionService.getPredictionsByGroupId(league.getId()).get(0).getBracketData();
        assertThat(saved.getCustomRounds()).containsExactly(List.of("Dos", "Cuatro"), List.of("Cuatro"));
        assertThat(saved.getChampion()).isEqualTo("Cuatro");
    }

    @Test
    @DisplayName("Sin cuadros rellenos, mover un cruce ya empezado al futuro también se avisa y no congela a nadie")
    void reopeningATieWithoutBracketsIsToldToo() {
        League league = customLeague(PoolFormat.FULL_BRACKET);
        String email = admin.getGoogleEmail();
        custom.setLockConfig(league.getId(), email, PredictionLockMode.PER_MATCH, 0, null);
        Long one = custom.addTeam(league.getId(), email, "Uno", "A").getId();
        Long two = custom.addTeam(league.getId(), email, "Dos", "A").getId();
        PredictionDataDTO groups = new PredictionDataDTO();
        groups.setGroups(java.util.Map.of("A", List.of("Uno", "Dos")));
        groups.setCustomRounds(List.of());
        predictionService.createPrediction(member.getGoogleEmail(), "Grupos", groups, league.getId());
        Long tie = custom.addMatch(league.getId(), email, new CustomMatchRequest(one, two,
                app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.ofInstant(tomorrow, AppTime.ZONE)), "bracket-1")).id();

        custom.setMatchDate(league.getId(), tie, email, Instant.now().minus(1, ChronoUnit.HOURS));
        assertThat(events.stream(MatchReopenedEvent.class)).isEmpty();
        custom.setMatchDate(league.getId(), tie, email, tomorrow);

        assertThat(events.stream(MatchReopenedEvent.class))
                .containsExactly(new MatchReopenedEvent(league.getId(), tie, admin.getId()));
        assertThat(custom.lockState(league.getId(), email).pickLocked(0, 0)).isFalse();
    }

    @Test
    @DisplayName("En una liga oficial, subir y bajar el margen no vuelve a abrir un partido cerrado con predicciones")
    void loweringTheMarginDoesNotReopenAnOfficialMatch() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        Competition competition = competitions.save(Competition.builder().name("Liga " + key).externalId("reo." + key).build());
        Match soon = officialMatch(competition, "Jornada 1", Instant.now().plus(5, ChronoUnit.DAYS));
        Match later = officialMatch(competition, "Jornada 2", Instant.now().plus(40, ChronoUnit.DAYS));
        League league = leagueService.createLeague(new NewLeague("Oficial", admin.getGoogleEmail(), competition.getId(),
                PoolFormat.MATCH_DAY, false, null, null));
        membershipService.join(league.getId(), member.getGoogleEmail());
        predict(member, league, soon.getId(), "1");
        predict(member, league, later.getId(), "1");

        lock(league, PredictionLockMode.PER_MATCH, 10 * 1440);
        assertThatThrownBy(() -> lock(league, PredictionLockMode.PER_MATCH, 0))
                .isInstanceOf(BusinessException.class).hasMessageContaining("ya cerradas");
        assertThat(editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow().getLockOffsetMinutes())
                .isEqualTo(10 * 1440);
        // Lo que no reabre nada se puede cambiar: más margen, u otro que deje cerrado lo cerrado.
        lock(league, PredictionLockMode.PER_MATCH, 6 * 1440);
        lock(league, PredictionLockMode.PER_ROUND, 12 * 1440);
    }

    @Test
    @DisplayName("Antes de guardar un cierre se dice cuántos partidos cerraría, sin guardarlo")
    void closingIsToldWithoutSaving() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        Competition competition = competitions.save(Competition.builder().name("Liga " + key).externalId("cie." + key).build());
        officialMatch(competition, "Jornada 1", Instant.now().minus(1, ChronoUnit.DAYS));
        officialMatch(competition, "Jornada 2", Instant.now().plus(5, ChronoUnit.DAYS));
        officialMatch(competition, "Jornada 2", Instant.now().plus(8, ChronoUnit.DAYS));
        officialMatch(competition, "Jornada 3", Instant.now().plus(40, ChronoUnit.DAYS));
        League league = leagueService.createLeague(new NewLeague("Oficial", admin.getGoogleEmail(), competition.getId(),
                PoolFormat.MATCH_DAY, false, null, null));
        membershipService.join(league.getId(), member.getGoogleEmail());

        assertThat(closing(league, PredictionLockMode.PER_MATCH, 6 * 1440)).isEqualTo(new LockClosing(1, 0, 0, false, true));
        assertThat(closing(league, PredictionLockMode.PER_ROUND, 6 * 1440)).isEqualTo(new LockClosing(2, 0, 0, false, true));
        assertThat(closing(league, PredictionLockMode.PER_MATCH, 60)).isEqualTo(new LockClosing(0, 0, 0, false, true));
        Edition saved = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
        assertThat(saved.getLockOffsetMinutes()).isZero();

        assertThatThrownBy(() -> custom.lockClosing(league.getId(), member.getGoogleEmail(),
                PredictionLockMode.PER_MATCH, 60, null)).isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("El cierre solo es definitivo si cierra algo con predicciones")
    void closingIsOnlyFinalWithPredictions() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        Long first = customMatch(league, "Uno", "Dos", "Jornada 1");
        Long later = customMatch(league, "Tres", "Cuatro", "Jornada 2");
        custom.setMatchDate(league.getId(), later, admin.getGoogleEmail(), Instant.now().plus(20, ChronoUnit.DAYS));
        predict(member, league, later, "1");
        assertThat(closing(league, PredictionLockMode.PER_MATCH, 2 * 1440)).isEqualTo(new LockClosing(1, 0, 0, false, true));

        predict(member, league, first, "1");
        assertThat(closing(league, PredictionLockMode.PER_MATCH, 2 * 1440)).isEqualTo(new LockClosing(1, 0, 0, false, false));

        League bracket = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(bracket.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_MATCH, 0, null);
        customMatch(bracket, "Uno", "Dos", "bracket-1");
        customMatch(bracket, "Tres", "Cuatro", "bracket-1");
        bracket(member, bracket, "Uno", "Tres");
        assertThat(closing(bracket, PredictionLockMode.PER_MATCH, 2 * 1440)).isEqualTo(new LockClosing(0, 2, 0, false, false));
    }

    @Test
    @DisplayName("En un cuadro propio, el aviso cuenta los cruces que se cerrarían")
    void closingCountsBracketTies() {
        League league = customLeague(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_MATCH, 0, null);
        customMatch(league, "Uno", "Dos", "bracket-1");
        customMatch(league, "Tres", "Cuatro", "bracket-1");

        assertThat(closing(league, PredictionLockMode.PER_MATCH, 2 * 1440)).isEqualTo(new LockClosing(0, 2, 0, false, true));
        assertThat(custom.lockState(league.getId(), admin.getGoogleEmail()).anyLocked()).isFalse();
    }

    @Test
    @DisplayName("Sin predicciones, el margen se puede corregir libremente")
    void withoutPredictionsTheMarginCanBeCorrected() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        customMatch(league, "Uno", "Dos", "Jornada 1");
        lock(league, PredictionLockMode.PER_MATCH, 10 * 1440);
        lock(league, PredictionLockMode.PER_MATCH, 0);
        assertThat(editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").map(Edition::getLockOffsetMinutes)).contains(0);
    }

    @Test
    @DisplayName("Al borrar una cuenta, su clave desaparece de los premios de la liga y las demás se quedan")
    void aDeletedAccountLeavesThePrizes() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        String gone = "u" + member.getId();
        String longer = gone + "7";
        prizes.save(league.getId(), new LeaguePrizesConfig(500, 5, null, null, 0, List.of(100),
                Map.of("Jornada 1", List.of(gone, longer), "Jornada 6", List.of(gone)), null), null, false, admin.getGoogleEmail());

        prizes.forgetUser(member.getId());

        assertThat(prizes.get(league.getId(), admin.getGoogleEmail()).config().excluded())
                .isEqualTo(Map.of("Jornada 1", List.of(longer), "Jornada 6", List.of()));
    }

    @Test
    @DisplayName("Unos premios que otra persona ha cambiado no se pisan; sin versión (la web de antes) se guardan")
    void prizesChangedByAnotherAdminAreNotOverwritten() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        String email = admin.getGoogleEmail();
        long opened = prizes.get(league.getId(), email).version();
        long first = prizes.save(league.getId(), prizesOf(500), opened, false, email).version();
        assertThat(prizes.get(league.getId(), email).version()).isEqualTo(first);

        // Dos que los ponen a la vez, y uno que guarda sobre lo que ya ha cambiado otro.
        assertThatThrownBy(() -> prizes.save(league.getId(), prizesOf(700), opened, false, email)).satisfies(this::isConflict);
        long second = prizes.save(league.getId(), prizesOf(1000), first, false, email).version();
        assertThatThrownBy(() -> prizes.save(league.getId(), prizesOf(700), first, false, email)).satisfies(this::isConflict);
        assertThat(prizes.get(league.getId(), email).config().feeCents()).isEqualTo(1000);

        assertThat(prizes.save(league.getId(), prizesOf(800), null, false, email).version()).isGreaterThan(second);
        assertThat(prizes.get(league.getId(), email).config().feeCents()).isEqualTo(800);
    }

    @Test
    @DisplayName("Lo que valía en los pagos terminados se guarda, y la web de antes, que no lo manda, no lo borra")
    void paidPrizesKeepTheirTerms() {
        League league = customLeague(PoolFormat.MATCH_DAY);
        String email = admin.getGoogleEmail();
        var paid = List.of(new LeaguePrizesConfig.PaidTerms(null, "Jornada 5", 500, 5, 100, List.of(70, 30)),
                new LeaguePrizesConfig.PaidTerms("Jornada 9", "Jornada 9", 500, 1, 100, List.of(100)));
        prizes.save(league.getId(), new LeaguePrizesConfig(1000, 3, null, null, 0, List.of(100),
                Map.of("Jornada 1", List.of("u" + member.getId())), paid), 0L, false, email);

        prizes.save(league.getId(), prizesOf(800), null, false, email);
        prizes.forgetUser(member.getId());

        assertThat(prizes.get(league.getId(), email).config().previous()).isEqualTo(paid);
        assertThat(prizes.get(league.getId(), email).config().feeCents()).isEqualTo(800);
    }

    private LeaguePrizesConfig prizesOf(int feeCents) {
        return new LeaguePrizesConfig(feeCents, 5, null, null, 0, List.of(100), Map.of(), null);
    }

    private void isConflict(Throwable failure) {
        assertThat(failure).isInstanceOfSatisfying(BusinessException.class,
                conflict -> assertThat(conflict.getStatus()).isEqualTo(HttpStatus.CONFLICT));
    }

    private void lock(League league, PredictionLockMode mode, int minutes) {
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), mode, minutes, null);
    }

    private LockClosing closing(League league, PredictionLockMode mode, int minutes) {
        return custom.lockClosing(league.getId(), admin.getGoogleEmail(), mode, minutes, null);
    }

    private MatchChangeEffect effect(League league, Long match, Instant date) {
        return custom.matchChangeEffect(league.getId(), match, admin.getGoogleEmail(), false, date);
    }

    private League customLeague(PoolFormat format) {
        League league = leagueService.createLeague(NewLeague.custom("Propia", admin.getGoogleEmail(), "Torneo", format));
        membershipService.join(league.getId(), member.getGoogleEmail());
        return league;
    }

    private Long customMatch(League league, String home, String away, String round) {
        String email = admin.getGoogleEmail();
        return custom.addMatch(league.getId(), email, new CustomMatchRequest(
                custom.addTeam(league.getId(), email, home).getId(), custom.addTeam(league.getId(), email, away).getId(),
                app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.ofInstant(tomorrow, AppTime.ZONE)), round)).id();
    }

    private Match officialMatch(Competition competition, String round, Instant date) {
        return matches.save(Match.builder().competition(competition).round(round).matchDate(date)
                .homeTeam(teams.save(Team.builder().name("L " + UUID.randomUUID()).build()))
                .awayTeam(teams.save(Team.builder().name("V " + UUID.randomUUID()).build()))
                .externalId(UUID.randomUUID().toString()).build());
    }

    private void predict(UserAccount user, League league, Long matchId, String sign) {
        matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), league.getId(),
                List.of(MatchPredictionItemDTO.builder().matchId(matchId).sign(sign).build()));
    }

    private void bracket(UserAccount user, League league, String first, String second) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of(first, second), List.of("Tres".equals(second) ? "Tres" : second)));
        data.setChampion("Tres".equals(second) ? "Tres" : second);
        predictionService.createPrediction(user.getGoogleEmail(), "Cuadro", data, league.getId());
    }

    private MatchdayFixturePredictionDTO fixture(UserAccount user, League league, Long matchId) {
        return matchPredictionService.getMatchdayFixtures(user.getGoogleEmail(), league.getId(), null).stream()
                .filter(one -> one.getMatchId().equals(matchId)).findFirst().orElseThrow();
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
