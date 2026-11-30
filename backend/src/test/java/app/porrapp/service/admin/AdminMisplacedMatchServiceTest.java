package app.porrapp.service.admin;

import app.porrapp.dto.AdminMisplacedMatchDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdminMisplacedMatchServiceTest {

    private final EditionRepository editions = mock(EditionRepository.class);
    private final CompetitionRepository competitions = mock(CompetitionRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final AdminMisplacedMatchService service = new AdminMisplacedMatchService(editions, competitions, matches);

    private static Match match(long id, String round, String date, boolean finished) {
        return Match.builder()
                .id(id)
                .round(round)
                .matchDate(date == null ? null : Instant.parse(date + "T20:00:00Z"))
                .finished(finished)
                .status(finished ? MatchStatusNormalized.FINISHED : MatchStatusNormalized.SCHEDULED)
                .homeTeam(Team.builder().id(id * 10).name("Local " + id).build())
                .awayTeam(Team.builder().id(id * 10 + 1).name("Visitante " + id).build())
                .build();
    }

    /** LaLiga a finales de noviembre: la 14 jugada, la 15 por jugar, dos de la 23 y un aplazado de la 8 en medio. */
    private static List<Match> laLiga() {
        Match postponed = match(400, "Jornada 13", "2026-11-22", false);
        postponed.setStatus(MatchStatusNormalized.POSTPONED);
        return List.of(
                match(500, "Jornada 8", "2026-10-18", true),
                match(501, "Jornada 8", "2026-10-19", true),
                match(515, "Jornada 8", "2026-12-09", false),
                match(401, "Jornada 13", "2026-11-22", true),
                postponed,
                match(700, "Jornada 14", "2026-11-29", true),
                match(701, "Jornada 14", "2026-11-30", true),
                match(750, "Jornada 15", "2026-12-05", false),
                match(751, "Jornada 15", "2026-12-07", false),
                match(760, "Jornada 16", "2026-12-12", false),
                match(840, "Jornada 23", "2026-12-02", false),
                match(841, "Jornada 23", "2026-12-02", false),
                match(842, "Jornada 23", "2027-02-07", false));
    }

    @Test
    void findsTheAdvancedTheLateAndThePostponedMatches() {
        List<AdminMisplacedMatchDTO> rows = AdminMisplacedMatchService.find("LaLiga", laLiga());

        assertThat(rows)
                .extracting(AdminMisplacedMatchDTO::matchId, AdminMisplacedMatchDTO::kind,
                        AdminMisplacedMatchDTO::round, AdminMisplacedMatchDTO::playedInRound)
                .containsExactlyInAnyOrder(
                        tuple(840L, "ADVANCED", "Jornada 23", "Jornada 14"),
                        tuple(841L, "ADVANCED", "Jornada 23", "Jornada 14"),
                        tuple(515L, "LATE", "Jornada 8", "Jornada 15"),
                        tuple(400L, "POSTPONED", "Jornada 13", null));
        assertThat(rows).filteredOn(row -> row.matchId() == 840L).singleElement()
                .satisfies(row -> {
                    assertThat(row.competition()).isEqualTo("LaLiga");
                    assertThat(row.match()).isEqualTo("Local 840 - Visitante 840");
                    assertThat(row.matchDate()).isEqualTo(Instant.parse("2026-12-02T20:00:00Z"));
                });
    }

    @Test
    void aLateMatchDoesNotMakeTheNextRoundsLookAdvanced() {
        // El 515 de la jornada 8 cae el 9 de diciembre, entre la 15 y la 16, y no las convierte en adelantadas.
        List<AdminMisplacedMatchDTO> rows = AdminMisplacedMatchService.find("LaLiga", laLiga());

        assertThat(rows).extracting(AdminMisplacedMatchDTO::matchId).doesNotContain(750L, 751L, 760L, 842L);
    }

    @Test
    void nothingIsMisplacedWhenTheRoundsGoInOrder() {
        List<Match> calendar = List.of(
                match(1, "Jornada 1", "2026-08-16", true),
                match(2, "Jornada 1", "2026-08-17", true),
                match(3, "Jornada 2", "2026-08-23", false),
                match(4, "Jornada 2", "2026-08-24", false),
                match(5, "Jornada 3", "2026-08-30", false));

        assertThat(AdminMisplacedMatchService.find("LaLiga", calendar)).isEmpty();
    }

    @Test
    void roundsWithoutNumberAreNeverAdvanced() {
        List<Match> calendar = List.of(
                match(1, "Octavos de final", "2026-12-10", false),
                match(2, "r32", "2026-12-12", false));

        assertThat(AdminMisplacedMatchService.find("Copa", calendar)).isEmpty();
    }

    @Test
    void listsOnlyTheCompetitionsOfActiveLeaguesSortedByCompetitionAndDate() {
        when(editions.findCompetitionIdsInUse()).thenReturn(List.of(2L, 1L));
        when(competitions.findAllById(List.of(2L, 1L))).thenReturn(List.of(
                Competition.builder().id(1L).name("LaLiga").build(),
                Competition.builder().id(2L).name("Champions").build()));
        when(matches.findByCompetitionId(1L)).thenReturn(laLiga());
        Match late = match(90, "Jornada 1", "2026-12-20", false);
        when(matches.findByCompetitionId(2L)).thenReturn(List.of(
                match(91, "Jornada 1", "2026-10-01", true), late));

        List<AdminMisplacedMatchDTO> rows = service.list();

        assertThat(rows).extracting(AdminMisplacedMatchDTO::competition, AdminMisplacedMatchDTO::matchId)
                .containsExactly(
                        tuple("Champions", 90L),
                        tuple("LaLiga", 400L),
                        tuple("LaLiga", 840L),
                        tuple("LaLiga", 841L),
                        tuple("LaLiga", 515L));
    }

    @Test
    void withoutActiveLeaguesNothingIsRead() {
        when(editions.findCompetitionIdsInUse()).thenReturn(List.of());

        assertThat(service.list()).isEmpty();
        verifyNoInteractions(competitions, matches);
    }
}
