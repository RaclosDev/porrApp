package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Crear una liga de temporada completa: zonas de la fase regular, jornadas y eliminatorias. */
class LeagueServiceSeasonTest {

    private static final String EMAIL = "admin@example.test";
    private static final long CHAMPIONS = 20L;

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final CompetitionRepository competitions = mock(CompetitionRepository.class);
    private final EditionRepository editions = mock(EditionRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private LeagueService service;

    @BeforeEach
    void setUp() {
        service = new LeagueService(leagues, mock(PredictionRepository.class), users, competitions, editions,
                memberships, matches, mock(TeamRepository.class),
                mock(ApplicationEventPublisher.class), new LeagueSeasons(competitions, leagues),
                new LeagueFactory(leagues, memberships));
        when(users.findByGoogleEmail(EMAIL)).thenReturn(Optional.of(UserAccount.builder().id(1L).googleEmail(EMAIL).build()));
        when(leagues.findByJoinCode(any())).thenReturn(Optional.empty());
        when(leagues.save(any(League.class))).thenAnswer(call -> {
            League league = call.getArgument(0);
            league.setId(9L);
            return league;
        });
        when(competitions.findById(CHAMPIONS)).thenReturn(Optional.of(Competition.builder().id(CHAMPIONS)
                .name("Champions League").externalId("uefa.champions").season("2026/27").formatType("TOURNAMENT")
                .build()));
    }

    @Test
    @DisplayName("Guarda las fases elegidas y se cierra por partes")
    void savesThePhases() {
        when(matches.findFirstRegularPhaseDate(CHAMPIONS)).thenReturn(Instant.now().plus(30, ChronoUnit.DAYS));

        service.createLeague(season(EnumSet.allOf(SeasonPhase.class)));

        ArgumentCaptor<Edition> edition = ArgumentCaptor.forClass(Edition.class);
        verify(editions).save(edition.capture());
        assertEquals(PoolFormat.SEASON, edition.getValue().getPoolFormat());
        assertEquals(EnumSet.allOf(SeasonPhase.class), edition.getValue().getSeasonPhases());
        assertEquals(PredictionLockMode.PER_ROUND, edition.getValue().getLockMode());
    }

    @Test
    @DisplayName("Con la fase regular empezada ya no se predicen las zonas, pero sí las eliminatorias")
    void standingsNeedTheRegularPhaseAhead() {
        when(matches.findFirstRegularPhaseDate(CHAMPIONS)).thenReturn(Instant.now().minus(60, ChronoUnit.DAYS));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.createLeague(season(EnumSet.of(SeasonPhase.STANDINGS, SeasonPhase.KNOCKOUTS))));
        assertTrue(error.getMessage().contains("ya ha empezado"), error.getMessage());

        service.createLeague(season(EnumSet.of(SeasonPhase.KNOCKOUTS)));
        verify(editions).save(any(Edition.class));
    }

    @Test
    @DisplayName("Hay que elegir alguna fase")
    void needsAPhase() {
        assertThrows(BusinessException.class, () -> service.createLeague(season(EnumSet.noneOf(SeasonPhase.class))));
        assertThrows(BusinessException.class, () -> service.createLeague(season(null)));
    }

    @Test
    @DisplayName("Solo las competiciones con formato de temporada que la admiten, y nunca una personalizada")
    void onlyOfficialCompetitionsWithASeasonFormat() {
        when(competitions.findById(21L)).thenReturn(Optional.of(Competition.builder().id(21L).name("LaLiga")
                .externalId("esp.1").season("2026/27").formatType("LEAGUE").build()));

        BusinessException laLiga = assertThrows(BusinessException.class, () -> service.createLeague(
                new NewLeague("LaLiga", EMAIL, 21L, PoolFormat.SEASON, null, null, null)
                        .withSeasonPhases(EnumSet.of(SeasonPhase.MATCHDAYS))));
        assertTrue(laLiga.getMessage().contains("temporada completa"), laLiga.getMessage());

        BusinessException custom = assertThrows(BusinessException.class, () -> service.createLeague(
                new NewLeague("Mía", EMAIL, null, PoolFormat.SEASON, null, "Mi torneo", null)
                        .withSeasonPhases(EnumSet.of(SeasonPhase.MATCHDAYS))));
        assertTrue(custom.getMessage().contains("competición oficial"), custom.getMessage());
    }

    private static NewLeague season(Set<SeasonPhase> phases) {
        return new NewLeague("Champions", EMAIL, CHAMPIONS, PoolFormat.SEASON, null, null, null)
                .withSeasonPhases(phases);
    }
}
