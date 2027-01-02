package app.porrapp.service.formulaone;

import app.porrapp.dto.GrandPrixBoardDTO;
import app.porrapp.dto.GrandPrixPickRequest;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Predicciones de la temporada para las estadísticas y el buscador de una liga de Fórmula 1. */
@ExtendWith(MockitoExtension.class)
class GrandPrixSeasonPicksTest {

    private static final Long GROUP_ID = 10L;
    private static final String EMAIL = "ana@test.com";

    @Mock
    private EditionRepository editionRepository;
    @Mock
    private MatchRepository matchRepository;
    @Mock
    private MatchPredictionRepository matchPredictionRepository;
    @Mock
    private UserAccountRepository userAccountRepository;
    @Mock
    private MembershipRepository membershipRepository;
    @Mock
    private LeagueService leagueService;

    @InjectMocks
    private GrandPrixService service;

    private Competition competition;
    private Edition edition;
    private Instant now;

    @BeforeEach
    void setUp() {
        // A mitad de temporada: a primeros de año, unos días antes ya es la temporada anterior.
        now = Instant.parse("2026-06-15T12:00:00Z");
        service.setClock(Clock.fixed(now, ZoneOffset.UTC));
        competition = Competition.builder().id(5L).build();
        edition = Edition.builder()
                .id(100L)
                .league(League.builder().id(GROUP_ID).name("Liga").build())
                .competition(competition)
                .status("ACTIVE")
                .poolFormat(PoolFormat.GRAND_PRIX)
                .build();
        lenient().when(editionRepository.findByLeagueIdAndStatus(GROUP_ID, "ACTIVE")).thenReturn(Optional.of(edition));
    }

    private Match grandPrix(long id, Instant qualifying, boolean finished) {
        return Match.builder()
                .id(id)
                .competition(competition)
                .round("Gran Premio " + id)
                .matchDate(qualifying)
                .finished(finished)
                .status(finished ? MatchStatusNormalized.FINISHED : MatchStatusNormalized.SCHEDULED)
                .build();
    }

    private MatchPrediction pick(Match match, long userId, String name, String email, long winner, Integer points) {
        UserAccount user = UserAccount.builder().id(userId).participantName(name).googleEmail(email).build();
        Prediction prediction = Prediction.builder().id(userId).user(user).edition(edition).build();
        return MatchPrediction.builder()
                .prediction(prediction)
                .match(match)
                .raceFirstDriverId(winner)
                .raceSecondDriverId(2L)
                .raceThirdDriverId(3L)
                .racePoleDriverId(winner)
                .pointsAwarded(points)
                .build();
    }

    @Test
    @DisplayName("Cierra en el segundo en que empieza la clasificación, o antes si se anula, y sin fecha no se abre")
    void locksWithTheQualifying() {
        Match open = grandPrix(1, now, false);
        assertFalse(GrandPrixService.isLocked(edition, open, now.minusSeconds(1)));
        assertTrue(GrandPrixService.isLocked(edition, open, now));
        assertTrue(GrandPrixService.isLocked(edition, open, now.plusSeconds(1)));
        assertTrue(GrandPrixService.isLocked(edition, grandPrix(2, null, false), now));
        for (MatchStatusNormalized status : MatchStatusNormalized.values()) {
            open.setStatus(status);
            assertEquals(!status.isOpenForPrediction(), GrandPrixService.isLocked(edition, open, now.minusSeconds(1)));
        }
    }

    @Test
    @DisplayName("Solo salen los Grandes Premios cerrados, con las predicciones de toda la liga")
    void onlyClosedGrandsPrix() {
        Match finished = grandPrix(1, now.minus(10, ChronoUnit.DAYS), true);
        Match qualifyingStarted = grandPrix(2, now.minus(1, ChronoUnit.HOURS), false);
        Match open = grandPrix(3, now.plus(6, ChronoUnit.DAYS), false);
        when(matchRepository.findByCompetitionIdOrderByMatchDateAsc(5L))
                .thenReturn(List.of(finished, qualifyingStarted, open));
        when(matchPredictionRepository.findWithMatchAndUserByEditionId(100L)).thenReturn(List.of(
                pick(finished, 1, "Ana", EMAIL, 11, 4),
                pick(finished, 2, "Berto", "berto@test.com", 12, 9),
                pick(qualifyingStarted, 2, "Berto", "berto@test.com", 12, null),
                // Abierto: ni la de otro ni la propia entran en las estadísticas.
                pick(open, 1, "Ana", EMAIL, 11, null),
                pick(open, 2, "Berto", "berto@test.com", 14, null)));

        List<GrandPrixBoardDTO.RacePicks> races = service.seasonPicks(EMAIL, GROUP_ID);

        assertEquals(List.of(1L, 2L), races.stream().map(GrandPrixBoardDTO.RacePicks::matchId).toList());
        // Más puntos primero.
        assertEquals(List.of("Berto", "Ana"),
                races.get(0).picks().stream().map(GrandPrixBoardDTO.MemberPick::name).toList());
        GrandPrixBoardDTO.MemberPick mine = races.get(0).picks().get(1);
        assertTrue(mine.mine());
        assertEquals(11L, mine.pick().first());
        assertEquals(11L, mine.pick().pole());
        assertEquals(1, races.get(1).picks().size());
    }

    @Test
    @DisplayName("Las de un Gran Premio se piden solo de la liga; abierto, solo sale la propia")
    void memberPicksOfTheLeagueOnly() {
        Match open = grandPrix(3, now.plus(6, ChronoUnit.DAYS), false);
        when(matchRepository.findById(3L)).thenReturn(Optional.of(open));
        when(matchPredictionRepository.findWithUserByEditionIdAndMatchIds(100L, List.of(3L))).thenReturn(List.of(
                pick(open, 1, "Ana", EMAIL, 11, null),
                pick(open, 2, "Berto", "berto@test.com", 14, null)));

        assertEquals(List.of("Ana"), service.memberPicks(EMAIL, GROUP_ID, 3L).stream()
                .map(GrandPrixBoardDTO.MemberPick::name).toList());
        verify(matchPredictionRepository, never()).findByMatchId(any());
    }

    @Test
    @DisplayName("Un Gran Premio cerrado sin predicciones sale vacío")
    void closedWithoutPicks() {
        when(matchRepository.findByCompetitionIdOrderByMatchDateAsc(5L))
                .thenReturn(List.of(grandPrix(1, now.minus(2, ChronoUnit.DAYS), true)));
        when(matchPredictionRepository.findWithMatchAndUserByEditionId(100L)).thenReturn(List.of());

        List<GrandPrixBoardDTO.RacePicks> races = service.seasonPicks(EMAIL, GROUP_ID);

        assertEquals(1, races.size());
        assertTrue(races.get(0).picks().isEmpty());
    }

    @Test
    @DisplayName("Con todo abierto no se consulta ninguna predicción")
    void nothingBeforeTheFirstLock() {
        when(matchRepository.findByCompetitionIdOrderByMatchDateAsc(5L))
                .thenReturn(List.of(grandPrix(1, now.plus(2, ChronoUnit.DAYS), false)));

        assertTrue(service.seasonPicks(EMAIL, GROUP_ID).isEmpty());
        verify(matchPredictionRepository, never()).findWithMatchAndUserByEditionId(100L);
    }

    @Test
    @DisplayName("Con el calendario del año siguiente ya cargado, la liga sigue en su temporada")
    void theNextCalendarIsNotTheirs() {
        competition.setSeason("2026");
        Match last = grandPrix(1, Instant.parse("2026-12-05T14:00:00Z"), true);
        Match nextYear = grandPrix(2, Instant.parse("2027-03-13T14:00:00Z"), false);
        when(matchRepository.findById(2L)).thenReturn(Optional.of(nextYear));
        when(userAccountRepository.findByGoogleEmail(EMAIL))
                .thenReturn(Optional.of(UserAccount.builder().id(1L).googleEmail(EMAIL).build()));
        when(membershipRepository.existsById(any())).thenReturn(true);

        assertEquals(List.of(last), GrandPrixService.season(competition, List.of(last, nextYear), now));
        BusinessException error = assertThrows(BusinessException.class, () -> service.savePick(EMAIL, GROUP_ID, 2L,
                new GrandPrixPickRequest(1L, 2L, 3L, 1L, null)));
        assertTrue(error.getMessage().contains("próxima temporada"));
        verify(matchPredictionRepository, never()).save(any());
    }

    @Test
    @DisplayName("Quien no puede ver la liga no recibe nada")
    void rejectsOutsiders() {
        doThrow(BusinessException.forbidden("No perteneces a esta liga privada"))
                .when(leagueService).assertCanView(GROUP_ID, "otro@test.com");

        assertThrows(BusinessException.class, () -> service.seasonPicks("otro@test.com", GROUP_ID));
        verify(matchPredictionRepository, never()).findWithMatchAndUserByEditionId(100L);
    }

    @Test
    @DisplayName("El Mundial de una liga es el de su temporada: el vigente, o el de su año si ya está archivada")
    void standingsBelongToTheLeagueSeason() {
        assertNull(service.standingsSeason(EMAIL, GROUP_ID));

        competition.setSeason("2026");
        competition.setArchivedAt(now);
        assertEquals(2026, service.standingsSeason(EMAIL, GROUP_ID));

        // Sin saber de qué año es no se enseña el Mundial en curso, que sería el de otra temporada.
        competition.setSeason(null);
        assertThrows(BusinessException.class, () -> service.standingsSeason(EMAIL, GROUP_ID));
    }

    @Test
    @DisplayName("El Mundial tampoco se enseña a quien no puede ver la liga")
    void standingsRejectOutsiders() {
        doThrow(BusinessException.forbidden("No perteneces a esta liga privada"))
                .when(leagueService).assertCanView(GROUP_ID, "otro@test.com");

        assertThrows(BusinessException.class, () -> service.standingsSeason("otro@test.com", GROUP_ID));
    }

    @Test
    @DisplayName("Una liga que no es de Fórmula 1 no tiene predicciones de Gran Premio")
    void rejectsOtherFormats() {
        edition.setPoolFormat(PoolFormat.MATCH_DAY);

        assertThrows(BusinessException.class, () -> service.seasonPicks(EMAIL, GROUP_ID));
    }
}
