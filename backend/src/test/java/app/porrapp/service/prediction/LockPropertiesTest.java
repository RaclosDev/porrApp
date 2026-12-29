package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.*;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Lo que tiene que cumplirse en cualquier liga y a cualquier hora: lo abierto no lo ve nadie más, lo cerrado no se
 * puede cambiar y, sin tocar las fechas, nada se vuelve a abrir. Calendarios y cuadros al azar, con semilla fija.
 */
class LockPropertiesTest {
    /** Dos días antes del cambio de hora de otoño: los calendarios lo cruzan. */
    private static final Instant BASE = Instant.parse("2026-10-23T18:00:00Z");
    private static final int[] OFFSETS = {0, 1, 60, 1440};
    private static final String[] ROUNDS = {"Jornada 1", "Jornada 2", "Jornada 3", "r16", "group"};

    private final Random random = new Random(20261224);

    @ParameterizedTest
    @EnumSource(value = PredictionLockMode.class, names = {"FIXED_DATE", "PER_MATCH", "PER_DAY", "PER_ROUND"})
    @DisplayName("Por jornadas: guardar, ver lo ajeno y elegir partidos cierran en el mismo segundo")
    void matchesHideWhileOpenAndFreezeWhenClosed(PredictionLockMode mode) {
        for (int round = 0; round < 250; round++) {
            Edition edition = Edition.builder().poolFormat(PoolFormat.MATCH_DAY).lockMode(mode)
                    .lockOffsetMinutes(OFFSETS[random.nextInt(OFFSETS.length)])
                    .multiCompetition(random.nextInt(4) == 0).build();
            List<Match> calendar = calendar();
            Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, calendar, calendar);
            for (Match match : calendar) {
                Instant lockAt = locks.get(match.getId());
                // Al guardar se calcula el cierre de un solo partido; al listar, el de todos.
                assertEquals(lockAt, MatchdayLock.lockTimes(edition, List.of(match),
                        MatchdayLock.needsWholeCalendar(edition) ? calendar : List.of(match)).get(match.getId()));
                assertEquals(match.getMatchDate() == null, lockAt == null);
                boolean playable = !match.getFinished() && match.getStatus().isOpenForPrediction();
                if (lockAt == null) {
                    assertEquals(!playable, closed(edition, match, null, BASE));
                    continue;
                }
                Duration margin = Duration.ofMinutes(edition.getLockOffsetMinutes());
                assertFalse(lockAt.isAfter(match.getMatchDate().minus(margin)), "nunca después de empezar");
                assertEquals(!playable, closed(edition, match, lockAt, lockAt.minusSeconds(1)));
                assertTrue(closed(edition, match, lockAt, lockAt));
                assertTrue(closed(edition, match, lockAt, lockAt.plusSeconds(1)));
            }
        }
    }

    private static boolean closed(Edition edition, Match match, Instant lockAt, Instant now) {
        boolean saving = MatchdayLock.closure(edition, match, lockAt, now).isClosed();
        assertEquals(saving, MatchdayStatsService.isRevealed(match, lockAt, edition.isLocked(), now));
        assertEquals(saving, MatchSelectionService.startedOrClosed(match, lockAt, now));
        return saving;
    }

    private List<Match> calendar() {
        List<Match> calendar = new ArrayList<>();
        MatchStatusNormalized[] statuses = MatchStatusNormalized.values();
        for (long id = 1; id <= 4 + random.nextInt(12); id++) {
            calendar.add(Match.builder().id(id).round(ROUNDS[random.nextInt(ROUNDS.length)])
                    .matchDate(random.nextInt(10) == 0 ? null : someTime())
                    .status(random.nextInt(4) == 0 ? statuses[random.nextInt(statuses.length)] : MatchStatusNormalized.SCHEDULED)
                    .finished(random.nextInt(8) == 0).build());
        }
        return calendar;
    }

    /** De tres días antes a veinte después de {@link #BASE}, a cuartos de hora. */
    private Instant someTime() {
        return BASE.plus(Duration.ofMinutes(15L * (random.nextInt(23 * 96) - 3 * 96)));
    }

    @Test
    @DisplayName("Cuadros propios, oficiales y sorteados, en los cuatro cierres: lo que se ve es justo lo que ya no se cambia")
    void bracketsShowExactlyWhatCannotChange() {
        int partial = 0;
        for (int round = 0; round < 600; round++) {
            Bracket bracket = new Bracket(round % 3);
            CustomLockService.LockState previous = null;
            for (Instant now : bracket.moments()) {
                CustomLockService.LockState state = bracket.at(now);
                if (previous != null) assertFalse(ReopeningGuard.reopened(previous, state), "reabre solo con el tiempo");
                previous = state;
                partial += state.anythingClosed() && !state.fullyLocked() ? 1 : 0;
                bracket.check(state);
            }
        }
        assertTrue(partial > 500, "la mayoría de los casos tienen que estar a medio cerrar: " + partial);
    }

    private final class Bracket {
        private static final int OWN = 0;
        private static final int OFFICIAL = 1;
        private final MatchRepository matches = mock(MatchRepository.class);
        private final CustomLockService service = new CustomLockService(matches, mock(TeamRepository.class),
                mock(CompetitionTeamRepository.class), mock(EditionRepository.class));
        private final List<Match> fixtures = new ArrayList<>();
        private final Edition edition;
        private final PredictionDataDTO saved = new PredictionDataDTO();
        private long id = 1;

        Bracket(int kind) {
            League league = kind == OWN ? League.builder().id(1L).build() : null;
            Competition competition = Competition.builder().id(9L).ownerLeague(league).formatType("TOURNAMENT")
                    .externalId(kind == OWN ? null : kind == OFFICIAL ? "lol.worlds" : "uefa.champions").build();
            PredictionLockMode[] modes = kind == 2
                    ? new PredictionLockMode[]{PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH}
                    : new PredictionLockMode[]{PredictionLockMode.FIXED_DATE, PredictionLockMode.FIRST_MATCH,
                            PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH};
            edition = Edition.builder().competition(competition).createdAt(BASE.minus(Duration.ofDays(30)))
                    .poolFormat(kind == OWN && random.nextBoolean() ? PoolFormat.FULL_BRACKET : PoolFormat.KNOCKOUTS_ONLY)
                    .lockMode(modes[random.nextInt(modes.length)])
                    .lockOffsetMinutes(OFFSETS[random.nextInt(OFFSETS.length)]).build();
            when(matches.findByCompetitionId(9L)).thenReturn(fixtures);
            assertEquals(kind == 2, DrawnKnockout.applies(edition));

            Map<String, List<String>> groups = new LinkedHashMap<>();
            if (edition.getPoolFormat() == PoolFormat.FULL_BRACKET) {
                for (String group : List.of("A", "B")) {
                    groups.put(group, List.of(group + "1", group + "2"));
                    fixture("group", group, group + "1", group + "2");
                }
            }
            saved.setGroups(groups);
            int ties = kind == OWN ? 1 + random.nextInt(7) : 4;
            List<String> alive = new ArrayList<>();
            for (int tie = 0; tie < ties * 2; tie++) alive.add("T" + tie);
            // Un descanso en el último cruce de un cuadro propio.
            if (kind == OWN && ties > 1 && random.nextInt(3) == 0) alive.set(ties * 2 - 1, null);
            int created = 1 + random.nextInt(3);
            List<List<String>> picks = new ArrayList<>();
            for (int level = 0; alive.size() > 1; level++) {
                List<String> next = new ArrayList<>();
                List<String[]> pairs = new ArrayList<>();
                for (int pair = 0; pair * 2 < alive.size(); pair++) {
                    String home = alive.get(pair * 2);
                    String away = pair * 2 + 1 < alive.size() ? alive.get(pair * 2 + 1) : null;
                    if (level == 0 || away != null) pairs.add(new String[]{home, away});
                    next.add(away == null || random.nextBoolean() ? home : away);
                }
                // Las rondas siguientes se crean en cualquier orden y a veces a medias.
                if (level > 0) Collections.shuffle(pairs, random);
                if (level < created) {
                    int count = level == 0 || kind == 2 ? pairs.size() : 1 + random.nextInt(Math.max(1, pairs.size()));
                    String key = kind == OWN ? "bracket-" + (level + 1) : List.of("qf", "sf", "final").get(level);
                    pairs.stream().limit(count).forEach(pair -> fixture(key, null, pair[0], pair[1]));
                }
                picks.add(next);
                alive = next;
            }
            saved.setCustomRounds(picks);
            saved.setChampion(alive.get(0));
            service.setClock(Clock.fixed(BASE, CustomLockService.ZONE));
            if (edition.getLockMode() == PredictionLockMode.FIXED_DATE) edition.setLockDate(someTime());
            if (edition.getLockMode() == PredictionLockMode.FIRST_MATCH) edition.setLockDate(service.firstMatchLock(edition));
        }

        private void fixture(String round, String group, String home, String away) {
            fixtures.add(Match.builder().id(id++).competition(edition.getCompetition()).round(round).groupName(group)
                    .homeTeam(team(home)).awayTeam(team(away)).finished(false)
                    .matchDate(random.nextInt(8) == 0 ? null : someTime()).build());
        }

        private Team team(String name) {
            return name == null ? null : Team.builder().id((long) name.hashCode()).name(name).build();
        }

        /** Un segundo antes, en punto y un segundo después de cada cierre posible. */
        Collection<Instant> moments() {
            TreeSet<Instant> moments = new TreeSet<>();
            java.util.stream.Stream.concat(java.util.stream.Stream.ofNullable(edition.getLockDate()),
                            fixtures.stream().map(Match::getMatchDate).filter(Objects::nonNull)
                                    .map(date -> date.minus(Duration.ofMinutes(edition.getLockOffsetMinutes()))))
                    .forEach(at -> moments.addAll(List.of(at.minusSeconds(1), at, at.plusSeconds(1))));
            return moments;
        }

        CustomLockService.LockState at(Instant now) {
            service.setClock(Clock.fixed(now, CustomLockService.ZONE));
            CustomLockService.LockState state = service.state(edition);
            if (state.nextLockAt() != null) {
                assertTrue(state.nextLockAt().isAfter(now), "el próximo cierre está por llegar");
                service.setClock(Clock.fixed(state.nextLockAt(), CustomLockService.ZONE));
                assertTrue(closedParts(service.state(edition)) > closedParts(state), "y al llegar cierra algo");
            }
            return state;
        }

        private long closedParts(CustomLockService.LockState state) {
            return state.groups().size() + state.picks().stream().flatMap(List::stream).filter(Boolean::booleanValue).count()
                    + (state.fullyLocked() ? 1 : 0);
        }

        void check(CustomLockService.LockState state) {
            PredictionDataDTO shown = service.lockedPartsOnly(state, saved);
            assertDoesNotThrow(() -> service.requireLockedPartsUnchanged(state, saved, saved));
            saved.getGroups().keySet().forEach(group -> {
                PredictionDataDTO changed = copy();
                changed.getGroups().put(group, saved.getGroups().get(group).reversed());
                assertEquals(rejects(state, changed), shown.getGroups().containsKey(group));
            });
            for (int round = 0; round < saved.getCustomRounds().size(); round++) {
                for (int index = 0; index < saved.getCustomRounds().get(round).size(); index++) {
                    PredictionDataDTO changed = copy();
                    changed.getCustomRounds().get(round).set(index, "otro");
                    boolean rejected = rejects(state, changed);
                    boolean visible = shown.getCustomRounds().get(round).get(index) != null;
                    // Un pase directo no se elige: se ve sin estar cerrado, pero solo si se ve de dónde viene.
                    if (!rejected && visible && passesDirectly(round, index)) {
                        assertTrue(round == 0 || shown.getCustomRounds().get(round - 1).get(index * 2) != null,
                                "un pase directo no puede contar un cruce aún abierto");
                    } else assertEquals(rejected, visible);
                }
            }
            int last = saved.getCustomRounds().size() - 1;
            assertEquals(state.pickLocked(last, 0), shown.getChampion() != null);
        }

        private boolean passesDirectly(int round, int index) {
            if (round > 0) return index * 2 + 1 >= saved.getCustomRounds().get(round - 1).size();
            return fixtures.stream().filter(match -> "bracket-1".equals(match.getRound())).skip(index).findFirst()
                    .filter(match -> match.getAwayTeam() == null).isPresent();
        }

        private boolean rejects(CustomLockService.LockState state, PredictionDataDTO changed) {
            try {
                service.requireLockedPartsUnchanged(state, saved, changed);
                return false;
            } catch (BusinessException closed) {
                return true;
            }
        }

        private PredictionDataDTO copy() {
            PredictionDataDTO copy = new PredictionDataDTO();
            copy.setGroups(new LinkedHashMap<>(saved.getGroups()));
            List<List<String>> rounds = new ArrayList<>();
            saved.getCustomRounds().forEach(row -> rounds.add(new ArrayList<>(row)));
            copy.setCustomRounds(rounds);
            return copy;
        }
    }
}
