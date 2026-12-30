package app.porrapp.service.tournament;

import app.porrapp.dto.LeagueStandingDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonStanding;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.SeasonStandingRepository;
import app.porrapp.service.prediction.ScoreInvalidationService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

class SeasonStandingsFreezerTest {
    private static final Instant NOW = Instant.parse("2027-01-28T23:00:00Z");

    private final CompetitionRepository competitions = mock(CompetitionRepository.class);
    private final CompetitionService standings = mock(CompetitionService.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final SeasonStandingRepository frozen = mock(SeasonStandingRepository.class);
    private final ScoreInvalidationService scores = mock(ScoreInvalidationService.class);
    private final SeasonStandingsFreezer freezer = new SeasonStandingsFreezer(competitions, standings, frozen, scores,
            matches);
    private final Competition champions = Competition.builder().id(5L).name("UEFA Champions League")
            .externalId("uefa.champions").formatType("LEAGUE").season("2026/27").build();

    /** Tabla de la fase de liga con {@code played} partidos por equipo; el equipo {@code unknown} no casa. */
    private List<LeagueStandingDTO> leaguePhase(int played, Integer unknown) {
        SeasonFormat format = SeasonFormat.of(champions);
        List<LeagueStandingDTO> rows = new ArrayList<>();
        for (int rank = 1; rank <= 36; rank++) {
            rows.add(LeagueStandingDTO.builder().rank(rank).teamName("Club " + rank).gamesPlayed(played)
                    .teamId(unknown != null && unknown == rank ? null : 100L + rank).providerTable("League Phase")
                    .zone(LeagueStandingDTO.ZoneDTO.of(format.zoneOf(rank, 36))).build());
        }
        return rows;
    }

    @Test
    @DisplayName("Con todos los partidos jugados congela cada equipo con su puesto y su zona, y recalcula puntos")
    void freezesAFinishedTable() {
        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, null));
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());

        assertEquals(1, freezer.freeze(champions, NOW));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Collection<SeasonStanding>> saved = ArgumentCaptor.forClass(Collection.class);
        verify(frozen).saveAll(saved.capture());
        List<SeasonStanding> rows = List.copyOf(saved.getValue());
        assertEquals(36, rows.size());
        assertEquals("League Phase", rows.get(0).getId().getTableKey());
        assertEquals("direct", rows.get(7).getZoneKey());
        assertEquals("playoff", rows.get(8).getZoneKey());
        assertEquals(NOW, rows.get(0).getFrozenAt());
        verify(scores).invalidateCompetition(5L);
    }

    @Test
    @DisplayName("No congela una tabla a medias, ya congelada o con un equipo que no casa con el catálogo")
    void leavesUnfinishedFrozenOrUnknownTablesAlone() {
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());
        when(standings.getStandings(5L)).thenReturn(leaguePhase(7, null));
        assertEquals(0, freezer.freeze(champions, NOW), "falta una jornada");

        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, 12));
        assertEquals(0, freezer.freeze(champions, NOW), "un equipo sin casar puntuaría mal");

        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, null));
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of("League Phase"));
        assertEquals(0, freezer.freeze(champions, NOW), "ya congelada");

        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, null).subList(0, 20));
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());
        assertEquals(0, freezer.freeze(champions, NOW), "la tabla del proveedor llega a medias");

        verify(frozen, never()).saveAll(any());
        verify(scores, never()).invalidateCompetition(anyLong());
    }

    @Test
    @DisplayName("Una competición recién dada de alta espera a sus equipos sin dar un error; ya importada, lo da")
    void aTableWithoutItsTeamsImportedYetIsNotAnError() {
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());
        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, 12));
        var log = (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger(SeasonStandingsFreezer.class);
        var logged = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        logged.start();
        log.addAppender(logged);
        try {
            when(matches.countByCompetitionId(5L)).thenReturn(0L, 189L);
            assertEquals(0, freezer.freeze(champions, NOW));
            assertEquals(0, logged.list.size());

            assertEquals(0, freezer.freeze(champions, NOW));
            assertEquals(1, logged.list.size());
        } finally {
            log.detachAppender(logged);
        }
    }

    @Test
    @DisplayName("La clasificación calculada cuando no responde el proveedor no se congela, aunque esté completa")
    void neverFreezesTheFallbackTable() {
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());
        List<LeagueStandingDTO> fallback = leaguePhase(8, null);
        fallback.forEach(row -> row.setCalculated(true));
        when(standings.getStandings(5L)).thenReturn(fallback);

        assertEquals(0, freezer.freeze(champions, NOW));
        verify(frozen, never()).saveAll(any());
    }

    @Test
    @DisplayName("Con un partido de la fase aún en juego espera; las eliminatorias y los restos viejos no la retienen")
    void waitsForTheLastRegularMatch() {
        when(frozen.findFrozenTables(5L)).thenReturn(Set.of());
        when(standings.getStandings(5L)).thenReturn(leaguePhase(8, null));
        Match last = match(null, MatchStatusNormalized.LIVE, NOW.minus(2, ChronoUnit.HOURS));
        when(matches.findByCompetitionId(5L)).thenReturn(List.of(last));
        assertEquals(0, freezer.freeze(champions, NOW));

        last.setStatus(MatchStatusNormalized.FINISHED);
        last.setFinished(true);
        when(matches.findByCompetitionId(5L)).thenReturn(List.of(last,
                match("r16", MatchStatusNormalized.LIVE, NOW.minus(1, ChronoUnit.HOURS)),
                match(null, MatchStatusNormalized.SCHEDULED, NOW.minus(90, ChronoUnit.DAYS)),
                match(null, MatchStatusNormalized.POSTPONED, NOW.minus(1, ChronoUnit.HOURS)),
                match("Jornada 1", MatchStatusNormalized.SCHEDULED, NOW.plus(5, ChronoUnit.DAYS))));
        assertEquals(1, freezer.freeze(champions, NOW));
    }

    private static Match match(String round, MatchStatusNormalized status, Instant date) {
        return Match.builder().round(round).status(status).matchDate(date).finished(false).build();
    }

    @Test
    @DisplayName("Una liga sin fases o una temporada archivada no se congela")
    void onlyPhasedCurrentSeasons() {
        assertEquals(0, freezer.freeze(Competition.builder().id(1L).externalId("esp.1").build(), NOW));
        assertEquals(0, freezer.freeze(Competition.builder().id(5L).externalId("uefa.champions")
                .archivedAt(NOW).build(), NOW));
        verifyNoInteractions(standings);
    }
}
