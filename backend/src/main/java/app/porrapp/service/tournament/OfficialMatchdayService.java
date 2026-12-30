package app.porrapp.service.tournament;

import app.porrapp.service.sync.EventRounds;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.model.Competition;
import app.porrapp.model.FootballCatalog;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.sports.FootballDataClient;
import app.porrapp.sports.NflSchedule;
import app.porrapp.sports.FootballDataClient.OfficialFixture;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.scheduling.annotation.Scheduled;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Pone a los partidos de liga su jornada oficial de football-data.org ("Jornada 13").
 * ESPN no da el número de jornada; sin esto se deduce por fechas al crear cada partido.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OfficialMatchdayService {

    /** Margen alrededor del calendario oficial para no tocar partidos de otras temporadas. */
    private static final Duration SEASON_MARGIN = Duration.ofDays(30);
    /** Votos mínimos para relacionar un equipo oficial con uno propio. */
    private static final int MIN_VOTES = 2;
    /** Diferencia máxima de horario al reconocer un partido por su rival conocido. */
    private static final Duration OPPONENT_WINDOW = Duration.ofDays(2);
    private static final String[] CACHES = {"matches", "matchRadar", "matchdayStats", ScoreInvalidationService.LEADERBOARD_CACHE};

    private final FootballDataClient footballData;
    private final CompetitionRepository competitionRepository;
    private final MatchRepository matchRepository;
    private final PlatformTransactionManager transactionManager;
    private final CacheManager cacheManager;

    /** Una llamada por liga cada seis horas: muy por debajo del límite del plan gratuito (10 por minuto). */
    @Scheduled(initialDelay = 180_000, fixedDelay = 6 * 60 * 60 * 1000)
    @SchedulerLock(name = "officialMatchdays", lockAtMostFor = "PT30M", lockAtLeastFor = "PT5M")
    public void scheduledRefresh() {
        if (!footballData.isEnabled()) return;
        int relabeled = 0;
        for (var entry : footballData.competitionCodes().entrySet()) {
            try {
                relabeled += Math.max(0, refresh(entry.getKey(), entry.getValue()));
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception error) {
                log.warn("No se pudieron leer las jornadas oficiales de {}: {}", entry.getKey(), error.getMessage());
            }
        }
        if (relabeled > 0) clearCaches();
    }

    /**
     * {@link #refresh} no ha podido relacionar la mayoría de los partidos con el calendario oficial (en la
     * Champions todos los horarios tienen varios partidos y no se aprende ningún equipo): no toca nada.
     */
    static final int NOT_COVERED = -1;

    /**
     * Pone la jornada oficial a los partidos de una liga.
     *
     * @return partidos cuya jornada ha cambiado, o {@link #NOT_COVERED} si el calendario oficial no cubre
     *         la mayoría de los partidos de la temporada
     */
    int refresh(String slug, String code) throws Exception {
        Competition competition = competitionRepository.findByExternalId(slug).orElse(null);
        if (competition == null || !"LEAGUE".equalsIgnoreCase(competition.getFormatType())) return 0;
        List<OfficialFixture> fixtures = footballData.fetchSeasonFixtures(code);
        if (fixtures.isEmpty()) return 0;
        Integer changed = new TransactionTemplate(transactionManager).execute(status -> {
            Assignment assignment = assignMatchdays(matchRepository.findByCompetitionId(competition.getId()), fixtures);
            if (!assignment.coversSeason()) {
                log.info("Jornadas oficiales de {}: solo {} de {} partidos emparejados; se deducen por fechas",
                        slug, assignment.matchdays().size(), assignment.seasonMatches());
                return NOT_COVERED;
            }
            int count = 0;
            for (var assigned : assignment.matchdays().entrySet()) {
                String round = EventRounds.MATCHDAY_PREFIX + assigned.getValue();
                Match match = assigned.getKey();
                if (!round.equals(match.getRound())) {
                    match.setRound(round);
                    matchRepository.save(match);
                    count++;
                }
            }
            log.info("Jornadas oficiales de {}: {} de {} partidos emparejados, {} equipos relacionados, {} actualizados",
                    slug, assignment.matchdays().size(), assignment.seasonMatches(), assignment.linkedTeams(), count);
            return count;
        });
        return changed == null ? 0 : changed;
    }

    /** Jornada oficial de cada partido emparejado, con los totales para el registro. */
    record Assignment(Map<Match, Integer> matchdays, int seasonMatches, int linkedTeams) {
        /** Se ha emparejado al menos la mitad de los partidos de la temporada. */
        boolean coversSeason() {
            return seasonMatches > 0 && matchdays.size() * 2 >= seasonMatches;
        }
    }

    /**
     * Empareja los partidos propios con el calendario oficial. Los equipos de ambos proveedores se
     * relacionan por votación en los horarios en que solo se juega un partido, así un horario que
     * difiere entre proveedores no rompe la relación; luego cada partido se busca por su pareja
     * local-visitante, única en una temporada de liga, así un aplazado conserva su jornada.
     */
    static Assignment assignMatchdays(List<Match> matches, List<OfficialFixture> fixtures) {
        Map<Match, Integer> result = new IdentityHashMap<>();
        if (fixtures.isEmpty()) return new Assignment(result, 0, 0);
        Instant first = fixtures.stream().map(OfficialFixture::kickoff).min(Instant::compareTo).orElseThrow();
        Instant last = fixtures.stream().map(OfficialFixture::kickoff).max(Instant::compareTo).orElseThrow();

        Map<Instant, List<Match>> oursBySlot = new HashMap<>();
        List<Match> season = new ArrayList<>();
        for (Match match : matches) {
            if (EventRounds.isKnockout(match.getRound())) continue;
            if (match.getMatchDate() == null || match.getHomeTeam() == null || match.getAwayTeam() == null
                    || match.getHomeTeam().getId() == null || match.getAwayTeam().getId() == null) continue;
            Instant kickoff = kickoff(match);
            if (kickoff.isBefore(first.minus(SEASON_MARGIN)) || kickoff.isAfter(last.plus(SEASON_MARGIN))) continue;
            season.add(match);
            oursBySlot.computeIfAbsent(kickoff, k -> new ArrayList<>()).add(match);
        }
        Map<Instant, List<OfficialFixture>> officialBySlot = new HashMap<>();
        for (OfficialFixture fixture : fixtures) {
            officialBySlot.computeIfAbsent(fixture.kickoff().truncatedTo(ChronoUnit.MINUTES), k -> new ArrayList<>()).add(fixture);
        }

        Map<Long, Long> teamMap = learnTeams(oursBySlot, officialBySlot);
        linkByKnownOpponents(teamMap, season, fixtures);
        Map<String, OfficialFixture> byPair = new HashMap<>();
        for (OfficialFixture fixture : fixtures) {
            Long home = teamMap.get(fixture.homeTeamId());
            Long away = teamMap.get(fixture.awayTeamId());
            if (home != null && away != null) byPair.put(home + ":" + away, fixture);
        }
        for (Match match : season) {
            OfficialFixture fixture = byPair.get(match.getHomeTeam().getId() + ":" + match.getAwayTeam().getId());
            if (fixture != null) result.put(match, fixture.matchday());
        }
        return new Assignment(result, season.size(), teamMap.size());
    }

    /**
     * Id oficial → id propio. Cada horario con un único partido en ambos lados es un voto; gana el
     * equipo con mayoría clara y al menos dos votos, y dos equipos oficiales no comparten equipo propio.
     */
    private static Map<Long, Long> learnTeams(Map<Instant, List<Match>> ours, Map<Instant, List<OfficialFixture>> official) {
        Map<Long, Map<Long, Integer>> votes = new HashMap<>();
        for (var slot : ours.entrySet()) {
            List<OfficialFixture> candidates = official.get(slot.getKey());
            if (slot.getValue().size() != 1 || candidates == null || candidates.size() != 1) continue;
            Match match = slot.getValue().get(0);
            OfficialFixture fixture = candidates.get(0);
            votes.computeIfAbsent(fixture.homeTeamId(), k -> new HashMap<>()).merge(match.getHomeTeam().getId(), 1, Integer::sum);
            votes.computeIfAbsent(fixture.awayTeamId(), k -> new HashMap<>()).merge(match.getAwayTeam().getId(), 1, Integer::sum);
        }
        Map<Long, Long> mapping = new HashMap<>();
        votes.forEach((officialId, counts) -> {
            Long winner = majority(counts);
            if (winner != null) mapping.put(officialId, winner);
        });
        Map<Long, Long> owners = new HashMap<>();
        Set<Long> shared = new HashSet<>();
        mapping.forEach((officialId, ownId) -> {
            Long previous = owners.putIfAbsent(ownId, officialId);
            if (previous != null) {
                shared.add(previous);
                shared.add(officialId);
            }
        });
        shared.forEach(mapping::remove);
        return mapping;
    }

    /**
     * Completa los equipos que no se pudieron relacionar por horario: si en un partido oficial el rival
     * ya es conocido y ese rival juega en casa (o fuera) un único partido propio en esas fechas, el otro
     * equipo de ese partido es un voto. Se repite mientras se relacionen equipos nuevos.
     */
    private static void linkByKnownOpponents(Map<Long, Long> mapping, List<Match> season, List<OfficialFixture> fixtures) {
        for (int pass = 0; pass < 5; pass++) {
            Set<Long> taken = new HashSet<>(mapping.values());
            Map<Long, Map<Long, Integer>> votes = new HashMap<>();
            for (OfficialFixture fixture : fixtures) {
                Long home = mapping.get(fixture.homeTeamId());
                Long away = mapping.get(fixture.awayTeamId());
                if ((home == null) == (away == null)) continue;
                boolean knownHome = home != null;
                Long known = knownHome ? home : away;
                List<Match> candidates = season.stream()
                        .filter(m -> known.equals(knownHome ? m.getHomeTeam().getId() : m.getAwayTeam().getId()))
                        .filter(m -> Duration.between(kickoff(m), fixture.kickoff()).abs().compareTo(OPPONENT_WINDOW) <= 0)
                        .toList();
                if (candidates.size() != 1) continue;
                Match match = candidates.get(0);
                long other = knownHome ? match.getAwayTeam().getId() : match.getHomeTeam().getId();
                if (taken.contains(other)) continue;
                long unknownOfficial = knownHome ? fixture.awayTeamId() : fixture.homeTeamId();
                votes.computeIfAbsent(unknownOfficial, k -> new HashMap<>()).merge(other, 1, Integer::sum);
            }
            Map<Long, Long> learned = new HashMap<>();
            votes.forEach((officialId, counts) -> {
                Long winner = majority(counts);
                if (winner != null) learned.put(officialId, winner);
            });
            Set<Long> owners = new HashSet<>();
            Set<Long> shared = new HashSet<>();
            learned.values().forEach(own -> { if (!owners.add(own)) shared.add(own); });
            learned.values().removeIf(shared::contains);
            if (learned.isEmpty()) return;
            mapping.putAll(learned);
        }
    }

    /** Equipo con mayoría clara y al menos {@link #MIN_VOTES} votos, o {@code null}. */
    private static Long majority(Map<Long, Integer> counts) {
        var ranked = counts.entrySet().stream().sorted(Map.Entry.<Long, Integer>comparingByValue().reversed()).toList();
        int top = ranked.get(0).getValue();
        int second = ranked.size() > 1 ? ranked.get(1).getValue() : 0;
        return top >= MIN_VOTES && top > 2 * second ? ranked.get(0).getKey() : null;
    }

    /**
     * Numera las jornadas de una liga tras importar su calendario: con la jornada oficial de football-data
     * cuando la cubre y, si no, deduciéndolas del calendario ({@link #inferMatchdays}). Sin esto, cada día
     * con partidos sería una jornada distinta.
     *
     * @return partidos cuya jornada ha cambiado
     */
    public int numberMatchdays(Competition competition) {
        if (competition == null || competition.getId() == null || competition.getExternalId() == null
                || !"LEAGUE".equalsIgnoreCase(competition.getFormatType())
                // La NFL y la temporada regular de la NBA ya llegan con su semana.
                || NflSchedule.isNfl(competition.getExternalId())
                || app.porrapp.sports.EspnNbaDataProvider.isRegularSeason(competition.getExternalId())) {
            return 0;
        }
        String code = footballData.isEnabled() ? footballData.competitionCodes().get(competition.getExternalId()) : null;
        int changed = NOT_COVERED;
        if (code != null) {
            try {
                changed = refresh(competition.getExternalId(), code);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return 0;
            } catch (Exception error) {
                log.warn("No se pudieron leer las jornadas oficiales de {}: {}", competition.getExternalId(), error.getMessage());
                return 0;
            }
        }
        // Sin calendario oficial, o si no casa con el de ESPN (Champions), se deducen por fechas.
        if (changed == NOT_COVERED) {
            Integer inferred = new TransactionTemplate(transactionManager).execute(status -> {
                int count = 0;
                for (var assigned : inferMatchdays(matchRepository.findByCompetitionId(competition.getId()),
                        fillsGaps(competition)).entrySet()) {
                    String round = EventRounds.MATCHDAY_PREFIX + assigned.getValue();
                    Match match = assigned.getKey();
                    if (!round.equals(match.getRound())) {
                        match.setRound(round);
                        matchRepository.save(match);
                        count++;
                    }
                }
                log.info("Jornadas deducidas de {}: {} partidos actualizados", competition.getExternalId(), count);
                return count;
            });
            changed = inferred == null ? 0 : inferred;
        }
        if (changed > 0) clearCaches();
        return changed;
    }

    /**
     * Parón a partir del cual se da por empezada otra temporada. Entre temporadas pasan unos 80 días; el parón
     * de la MLS por el Mundial de 2026 fue de 52, y no es otra temporada.
     */
    private static final Duration NEW_SEASON_GAP = Duration.ofDays(60);

    /**
     * Jornadas de la temporada en curso cuando no hay calendario oficial: en orden de su fecha original
     * (aplazar o adelantar un partido no mueve los demás de jornada), una jornada se cierra cuando un equipo
     * volvería a jugar o ya tiene todos sus partidos (la mitad de los equipos). Los partidos de antes del último parón largo son de otra temporada y no se numeran.
     */
    static Map<Match, Integer> inferMatchdays(List<Match> matches) {
        return inferMatchdays(matches, false);
    }

    /**
     * En las ligas de América, donde cada equipo juega una vez por jornada, un aplazado publicado ya con su fecha
     * nueva ocupa el hueco que dejó. La MLS no: sus equipos descansan y juegan entre semana sin orden.
     */
    static boolean fillsGaps(Competition competition) {
        FootballCatalog.Entry entry = FootballCatalog.of(competition.getExternalId());
        return entry != null && entry.gradual() || competition.shortTournament() != null;
    }

    static Map<Match, Integer> inferMatchdays(List<Match> matches, boolean fillGaps) {
        List<Match> dated = matches.stream()
                // Las eliminatorias de una competición de liga (Champions…) llevan su ronda, no una jornada.
                .filter(m -> !EventRounds.isKnockout(m.getRound()) && !EventRounds.isGroupPhase(m.getRound()))
                .filter(m -> m.getMatchDate() != null && hasTeams(m))
                .toList();
        // Un partido aplazado que el proveedor vuelve a dar con otro identificador va en la jornada del original.
        Map<String, Match> replaced = new HashMap<>();
        dated.stream().filter(OfficialMatchdayService::calledOff).forEach(m -> replaced.put(pair(m), m));
        Map<Match, Match> originals = new IdentityHashMap<>();
        dated.stream().filter(m -> !calledOff(m) && replaced.containsKey(pair(m)))
                .forEach(m -> originals.put(replaced.get(pair(m)), m));
        dated = dated.stream().filter(m -> !originals.containsValue(m)).sorted(Match.BY_BRACKET).toList();
        int seasonStart = 0;
        for (int i = 1; i < dated.size(); i++) {
            if (Duration.between(originalDate(dated.get(i - 1)), originalDate(dated.get(i))).compareTo(NEW_SEASON_GAP) > 0) {
                seasonStart = i;
            }
        }
        List<Match> season = dated.subList(seasonStart, dated.size());
        Set<Long> teams = new HashSet<>();
        season.forEach(m -> {
            teams.add(m.getHomeTeam().getId());
            teams.add(m.getAwayTeam().getId());
        });
        Map<Match, Integer> matchdays = numberByDate(season, teams.size() / 2, fillGaps);
        originals.forEach((original, again) -> {
            if (matchdays.containsKey(original)) matchdays.put(again, matchdays.get(original));
        });
        return matchdays;
    }

    private static boolean calledOff(Match match) {
        return match.getStatus() == MatchStatusNormalized.POSTPONED || match.getStatus() == MatchStatusNormalized.CANCELLED
                || match.getStatus() == MatchStatusNormalized.ABANDONED;
    }

    private static String pair(Match match) {
        return match.getHomeTeam().getId() + "-" + match.getAwayTeam().getId();
    }

    /**
     * Numera los partidos por fecha original, con como mucho {@code perRound} por jornada y uno por equipo.
     *
     * @param fillGaps si un partido va a la primera jornada en la que faltan sus dos equipos, y no siempre a la última:
     *                 así uno aplazado vuelve a la suya
     */
    private static Map<Match, Integer> numberByDate(List<Match> matches, int perRound, boolean fillGaps) {
        Map<Match, Integer> result = new IdentityHashMap<>();
        List<Set<Long>> rounds = new ArrayList<>();
        for (Match match : matches.stream().sorted(Match.BY_BRACKET).toList()) {
            Long home = match.getHomeTeam().getId();
            Long away = match.getAwayTeam().getId();
            int round = fillGaps ? 0 : Math.max(0, rounds.size() - 1);
            while (round < rounds.size() && (rounds.get(round).contains(home) || rounds.get(round).contains(away)
                    || rounds.get(round).size() / 2 >= Math.max(1, perRound))) round++;
            if (round == rounds.size()) rounds.add(new HashSet<>());
            rounds.get(round).addAll(List.of(home, away));
            result.put(match, round + 1);
        }
        return result;
    }

    /**
     * Fecha de cada partido de las eliminatorias que en realidad son grupos: en Colombia los cuadrangulares llegan
     * como «semifinales», con ocho equipos y todos contra todos. Cada fecha se predice y se cierra por separado, como
     * una jornada.
     *
     * @return partidos cuya ronda ha cambiado
     */
    public int labelGroupPhases(Competition competition) {
        int changed = 0;
        for (var labelled : groupPhases(matchRepository.findByCompetitionId(competition.getId())).entrySet()) {
            Match match = labelled.getKey();
            if (labelled.getValue().equals(match.getRound())) continue;
            match.setRound(labelled.getValue());
            matchRepository.save(match);
            changed++;
        }
        return changed;
    }

    static Map<Match, String> groupPhases(List<Match> matches) {
        // Los ya numerados van con los que aún llegan como semifinales.
        List<Match> phase = matches.stream().filter(match -> match.getMatchDate() != null && hasTeams(match)
                && ("sf".equals(match.getRound()) || EventRounds.isGroupPhase(match.getRound()))).toList();
        Map<Long, Set<Long>> rivals = new HashMap<>();
        for (Match match : phase) {
            rivals.computeIfAbsent(match.getHomeTeam().getId(), id -> new HashSet<>()).add(match.getAwayTeam().getId());
            rivals.computeIfAbsent(match.getAwayTeam().getId(), id -> new HashSet<>()).add(match.getHomeTeam().getId());
        }
        // Unas semifinales son dos cruces: cuatro equipos y un solo rival cada uno.
        boolean groups = rivals.size() > 4 || rivals.values().stream().anyMatch(teams -> teams.size() > 1)
                || phase.stream().anyMatch(match -> EventRounds.isGroupPhase(match.getRound()));
        if (!groups) return Map.of();
        boolean three = phase.stream().anyMatch(match -> match.getRound().startsWith(EventRounds.TRIANGULAR));
        Map<Match, String> result = new IdentityHashMap<>();
        numberByDate(phase, rivals.size() / (three ? 3 : 2), true).forEach((match, date) ->
                result.put(match, (three ? EventRounds.TRIANGULAR : EventRounds.QUADRANGULAR) + " · Fecha " + date));
        return result;
    }

    private static boolean hasTeams(Match match) {
        return match.getHomeTeam() != null && match.getAwayTeam() != null
                && match.getHomeTeam().getId() != null && match.getAwayTeam().getId() != null
                && !app.porrapp.model.Team.isPlaceholder(match.getHomeTeam())
                && !app.porrapp.model.Team.isPlaceholder(match.getAwayTeam());
    }

    private static Instant originalDate(Match match) {
        return match.getBracketDate() != null ? match.getBracketDate() : match.getMatchDate();
    }

    private static Instant kickoff(Match match) {
        return match.getMatchDate().truncatedTo(ChronoUnit.MINUTES);
    }

    private void clearCaches() {
        for (String name : CACHES) {
            Cache cache = cacheManager.getCache(name);
            if (cache != null) cache.clear();
        }
    }
}
