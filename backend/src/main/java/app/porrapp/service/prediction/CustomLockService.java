package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

/**
 * Qué partes de un pronóstico de cuadro (competición personalizada o torneo oficial con cuadro propio)
 * siguen abiertas. En los modos
 * {@link PredictionLockMode#PER_ROUND} y {@link PredictionLockMode#PER_MATCH} el cierre llega por
 * partes: un grupo se cierra al empezar su primer partido y cada ganador del cuadro, al empezar su
 * cruce (o el primero de su ronda), siempre restando el margen configurado.
 */
@Service
@RequiredArgsConstructor
public class CustomLockService {
    static final ZoneId ZONE = ZoneId.of("Europe/Madrid");

    private final MatchRepository matches;
    private final TeamRepository teams;
    private final CompetitionTeamRepository competitionTeams;
    private final EditionRepository editions;
    private Clock clock = Clock.system(ZONE);

    /** Solo para tests. */
    void setClock(Clock clock) {
        this.clock = clock;
    }

    /**
     * @param groups       grupos ya cerrados
     * @param picks        por ronda del cuadro, qué ganadores están cerrados (índice = cruce)
     * @param anyLocked    ya se ha cerrado algo: no se admiten pronósticos nuevos
     * @param fullyLocked  todo cerrado: el pronóstico ya no se puede cambiar
     * @param nextLockAt   próximo cierre conocido, o null
     * @param knockoutRounds en unas eliminatorias que se sortean ronda a ronda, sus rondas y cruces; null si no
     * @param standingsLockAt temporada completa: cuándo se cierra la predicción de zonas; null si no la tiene o
     *                        aún no hay partidos de la fase regular
     * @param standingsLocked la predicción de zonas ya está cerrada
     * @param byes         cruces de la primera ronda que son un descanso, en un cuadro cuyas rondas salen de los
     *                     cruces de la anterior; null si no lo es
     * @param ownMove      algo está cerrado solo para esta persona, por haber movido un partido ya cerrado
     */
    public record LockState(PredictionLockMode mode, int offsetMinutes, Instant lockDate,
                            List<String> groups, List<List<Boolean>> picks, boolean anyLocked,
                            boolean fullyLocked, Instant nextLockAt, List<DrawnKnockout.Round> knockoutRounds,
                            Instant standingsLockAt, boolean standingsLocked, List<Boolean> byes, boolean ownMove) {
        public LockState(PredictionLockMode mode, int offsetMinutes, Instant lockDate, List<String> groups,
                         List<List<Boolean>> picks, boolean anyLocked, boolean fullyLocked, Instant nextLockAt,
                         List<DrawnKnockout.Round> knockoutRounds, Instant standingsLockAt, boolean standingsLocked) {
            this(mode, offsetMinutes, lockDate, groups, picks, anyLocked, fullyLocked, nextLockAt, knockoutRounds,
                    standingsLockAt, standingsLocked, null, false);
        }

        LockState withOwnMove() {
            return new LockState(mode, offsetMinutes, lockDate, groups, picks, anyLocked, fullyLocked, nextLockAt,
                    knockoutRounds, standingsLockAt, standingsLocked, byes, true);
        }

        public LockState(PredictionLockMode mode, int offsetMinutes, Instant lockDate, List<String> groups,
                         List<List<Boolean>> picks, boolean anyLocked, boolean fullyLocked, Instant nextLockAt) {
            this(mode, offsetMinutes, lockDate, groups, picks, anyLocked, fullyLocked, nextLockAt, null);
        }

        public LockState(PredictionLockMode mode, int offsetMinutes, Instant lockDate, List<String> groups,
                         List<List<Boolean>> picks, boolean anyLocked, boolean fullyLocked, Instant nextLockAt,
                         List<DrawnKnockout.Round> knockoutRounds) {
            this(mode, offsetMinutes, lockDate, groups, picks, anyLocked, fullyLocked, nextLockAt, knockoutRounds,
                    null, false);
        }

        /** Ya hay algo cerrado que enseñar. Con fecha fija puede ser solo un grupo, sin contar en {@code anyLocked}. */
        public boolean anythingClosed() {
            return anyLocked || !groups.isEmpty();
        }

        public boolean groupLocked(String group) {
            return groups.contains(group);
        }

        public boolean pickLocked(int round, int index) {
            return round < picks.size() && index < picks.get(round).size() && picks.get(round).get(index);
        }

        /**
         * Lo elegido en ese cruce ya lo pueden ver los demás: está cerrado, o es un equipo que pasa directo (no se
         * elige) y se ve de dónde viene.
         */
        boolean pickShown(int round, int index) {
            if (pickLocked(round, index)) return true;
            if (byes == null || round >= picks.size() || index >= picks.get(round).size()) return false;
            if (round == 0) return index < byes.size() && byes.get(index);
            return index * 2 + 1 >= picks.get(round - 1).size() && pickShown(round - 1, index * 2);
        }
    }

    /** Cuadro completo propio con fecha fija: cada grupo se cierra al empezar y todo, con el primer cruce. */
    static boolean groupsFirst(Edition edition) {
        return edition.getPoolFormat() == PoolFormat.FULL_BRACKET
                && (edition.getLockMode() == null || edition.getLockMode() == PredictionLockMode.FIXED_DATE)
                && edition.getCompetition() != null && edition.getCompetition().getOwnerLeague() != null;
    }

    public LockState state(Edition edition) {
        return state(edition, Set.of());
    }

    /**
     * Como {@link #state(Edition)}, para quien movió la fecha de algún partido con las predicciones ya a la vista:
     * esos partidos ({@code frozen}) cuentan para esa persona como ya empezados.
     */
    public LockState state(Edition edition, Set<Long> frozen) {
        List<Match> all = edition.getCompetition() == null ? List.of()
                : matches.findByCompetitionId(edition.getCompetition().getId());
        return state(edition, all, frozen, clock);
    }

    /** Cómo estará el cierre en ese momento si no cambia nada: para saber qué se cierra entonces. */
    public LockState stateAt(Edition edition, List<Match> all, Set<Long> frozen, Instant moment) {
        return state(edition, all, frozen, Clock.fixed(moment, ZONE));
    }

    /** Calcula el cierre que quedaría al quitar un partido, antes de modificar la base de datos. */
    public LockState stateWithoutMatch(Edition edition, Long matchId) {
        List<Match> remaining = matches.findByCompetitionId(edition.getCompetition().getId()).stream()
                .filter(match -> !matchId.equals(match.getId())).toList();
        return state(edition, remaining, Set.of(), clock);
    }

    private LockState state(Edition edition, List<Match> all, Set<Long> frozen, Clock clock) {
        if (edition.getPoolFormat() == PoolFormat.SEASON) return seasonState(edition, all);
        if (PoolFormat.isMatchBased(edition.getPoolFormat())) {
            // Por jornadas (y superviviente) cada partido se cierra por su cuenta: aquí solo interesa el criterio elegido.
            return new LockState(MatchdayLock.mode(edition), Math.max(0, edition.getLockOffsetMinutes()), null,
                    List.of(), List.of(), false, edition.isLocked(clock), null);
        }
        if (DrawnKnockout.applies(edition)) return drawnState(edition, all);
        PredictionLockMode mode = edition.getLockMode() == null ? PredictionLockMode.FIXED_DATE : edition.getLockMode();
        int offset = Math.max(0, edition.getLockOffsetMinutes());
        Instant now = clock.instant();

        Competition competition = edition.getCompetition();
        List<List<Match>> bracket = competition == null ? List.of() : PredictableBracket.rounds(competition, all);
        List<Match> firstRound = bracket.isEmpty() ? List.of() : bracket.get(0);
        int totalRounds = 0;
        for (int count = firstRound.size(); count > 0; count = count == 1 ? 0 : (count + 1) / 2) totalRounds++;
        TreeSet<String> groupNames = new TreeSet<>();
        if (edition.getPoolFormat() == PoolFormat.FULL_BRACKET && competition != null) {
            Map<Long, String> groupOf = competitionTeams.groupByTeamId(competition.getId());
            teams.findByCompetitionIdOrderByNameAsc(competition.getId()).stream()
                    .map(team -> groupOf.get(team.getId()))
                    .filter(name -> name != null && !name.isBlank())
                    .forEach(groupNames::add);
        }
        // Los grupos de un torneo oficial solo cuentan si se pronostican (cuadro completo).
        if (competition != null
                && (competition.getOwnerLeague() != null || edition.getPoolFormat() == PoolFormat.FULL_BRACKET)) {
            all.stream().filter(match -> "group".equals(match.getRound()) && match.getGroupName() != null)
                    .forEach(match -> groupNames.add(match.getGroupName()));
        }

        List<Instant> upcoming = new ArrayList<>();
        Map<String, Boolean> groupLocks = new HashMap<>();
        for (String group : groupNames) {
            List<Match> fixtures = all.stream()
                    .filter(match -> "group".equals(match.getRound()) && group.equals(match.getGroupName())).toList();
            // Si se aplaza el partido que cerró el grupo, el grupo sigue cerrado: ya se vio.
            boolean seen = LockHistory.anyMoved(fixtures) && !closed(fixtures, edition, now).isEmpty();
            groupLocks.put(group, seen || anyStarted(edition, fixtures, offset, now, upcoming) || anyFrozen(fixtures, frozen));
        }
        List<String> lockedGroups = groupLocks.entrySet().stream().filter(Map.Entry::getValue)
                .map(Map.Entry::getKey).sorted().toList();

        if (!mode.progressive()) {
            // Con una fecha fija posterior a los grupos (el cuadro se rellena cuando ya se sabe quién pasa), cada
            // grupo propio se cierra igualmente al empezar y todo, con el primer cruce. Con solo grupos cerrados aún
            // se puede entrar.
            boolean groupsFirst = groupsFirst(edition);
            List<Match> ties = groupsFirst ? bracket.stream().flatMap(List::stream).toList() : List.of();
            boolean locked = edition.isLocked(clock) || (groupsFirst
                    ? anyFrozen(ties, frozen) || anyStarted(edition, ties, 0, now, upcoming) : !frozen.isEmpty());
            Instant lockDate = edition.getLockDate();
            Instant next = groupsFirst && lockDate != null ? java.util.stream.Stream.concat(upcoming.stream(),
                    java.util.stream.Stream.of(lockDate)).min(Comparator.naturalOrder()).orElse(null) : lockDate;
            List<List<Boolean>> picks = new ArrayList<>();
            for (int round = 0, count = firstRound.size(); round < totalRounds; round++, count = (count + 1) / 2) {
                picks.add(new ArrayList<>(java.util.Collections.nCopies(count, locked)));
            }
            List<String> closed = locked ? List.copyOf(groupNames) : groupsFirst ? lockedGroups : List.of();
            return new LockState(mode, offset, lockDate, closed, picks, locked, locked, locked ? null : next);
        }

        List<List<Boolean>> picks = new ArrayList<>();
        // Con solo un descanso no hay nada que elegir ni que cerrar: el cuadro está por hacer.
        boolean allPicks = totalRounds > 0 && !PredictableBracket.onlyBye(firstRound);
        int previous = 0;
        for (int round = 0, count = firstRound.size(); round < totalRounds; round++, previous = count, count = (count + 1) / 2) {
            List<Match> created = round < bracket.size() ? bracket.get(round) : List.of();
            List<List<Match>> slots = round == 0 ? firstRound.stream().map(List::of).toList()
                    : placed(firstRound, created, round, count);
            boolean roundLocked = mode == PredictionLockMode.PER_ROUND
                    && (anyStarted(edition, created, offset, now, upcoming) || anyFrozen(created, frozen));
            // Si se aplaza el cruce que cerró la ronda, los demás siguen cerrados: ya se vieron.
            List<Match> closedWithRound = mode == PredictionLockMode.PER_ROUND && !roundLocked && LockHistory.anyMoved(created)
                    ? closed(created, edition, now) : List.of();
            List<Boolean> row = new ArrayList<>();
            for (int index = 0; index < count; index++) {
                // Quien pasa por descanso no se elige: no cuenta para el cierre.
                boolean forced = round == 0 ? firstRound.get(index).getAwayTeam() == null : index * 2 + 1 >= previous;
                boolean locked = !forced && (roundLocked || anyFrozen(slots.get(index), frozen)
                        || slots.get(index).stream().anyMatch(closedWithRound::contains)
                        || anyStarted(edition, slots.get(index), offset, now,
                                mode == PredictionLockMode.PER_MATCH ? upcoming : new ArrayList<>()));
                row.add(locked);
                allPicks &= forced || locked;
            }
            picks.add(row);
        }
        boolean anyLocked = !lockedGroups.isEmpty() || picks.stream().flatMap(List::stream).anyMatch(Boolean::booleanValue);
        boolean fullyLocked = allPicks && lockedGroups.size() == groupNames.size();
        Instant next = upcoming.stream().filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
        return new LockState(mode, offset, null, lockedGroups, picks, anyLocked, fullyLocked,
                fullyLocked ? null : next, null, null, false,
                firstRound.stream().map(match -> match.getAwayTeam() == null).toList(), false);
    }

    /**
     * Eliminatorias sorteadas ronda a ronda: cada ronda se cierra al empezar su primer partido o, por
     * eliminatorias, cada cruce al empezar su ida (menos el margen). Lo que aún no se ha sorteado no se
     * cierra, y entrar tarde está permitido: solo se pierden las rondas ya cerradas.
     */
    private LockState drawnState(Edition edition, List<Match> all) {
        PredictionLockMode mode = edition.getLockMode() == PredictionLockMode.PER_MATCH
                ? PredictionLockMode.PER_MATCH : PredictionLockMode.PER_ROUND;
        int offset = Math.max(0, edition.getLockOffsetMinutes());
        Instant now = clock.instant();
        List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(edition, all);
        List<Instant> upcoming = new ArrayList<>();
        List<List<Boolean>> picks = new ArrayList<>();
        boolean anyLocked = false;
        for (DrawnKnockout.Round round : rounds) {
            List<Match> firstLegs = round.ties().stream().map(tie -> tie.legs().get(0)).toList();
            boolean drawn = round.drawn();
            boolean roundLocked = drawn && mode == PredictionLockMode.PER_ROUND
                    && anyStarted(edition, firstLegs, offset, now, upcoming);
            List<Match> closedWithRound = drawn && mode == PredictionLockMode.PER_ROUND && !roundLocked
                    && LockHistory.anyMoved(firstLegs) ? closed(firstLegs, edition, now) : List.of();
            List<Boolean> row = new ArrayList<>();
            for (Match firstLeg : firstLegs) {
                boolean locked = drawn && (roundLocked || closedWithRound.contains(firstLeg) || mode == PredictionLockMode.PER_MATCH
                        && anyStarted(edition, List.of(firstLeg), offset, now, upcoming));
                row.add(locked);
                anyLocked |= locked;
            }
            picks.add(row);
        }
        DrawnKnockout.Round last = rounds.isEmpty() ? null : rounds.get(rounds.size() - 1);
        boolean fullyLocked = last != null && "final".equals(last.key()) && last.drawn()
                && picks.get(picks.size() - 1).stream().allMatch(Boolean::booleanValue);
        Instant next = upcoming.stream().filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
        return new LockState(mode, offset, null, List.of(), picks, anyLocked, fullyLocked,
                fullyLocked ? null : next, rounds);
    }

    /**
     * Temporada completa: las eliminatorias (si las juega) se cierran ronda a ronda, como siempre, y la predicción
     * de zonas al empezar la fase regular. Las jornadas se cierran partido a partido por su cuenta ({@link MatchdayLock}).
     */
    private LockState seasonState(Edition edition, List<Match> all) {
        Instant standingsLockAt = SeasonStandingsService.lockAt(edition, matches);
        boolean standingsLocked = standingsLockAt != null && !clock.instant().isBefore(standingsLockAt);
        boolean standings = edition.playsPhase(app.porrapp.model.SeasonPhase.STANDINGS);
        int offset = Math.max(0, edition.getLockOffsetMinutes());
        if (!DrawnKnockout.applies(edition)) {
            return new LockState(MatchdayLock.mode(edition), offset, null, List.of(), List.of(), standingsLocked,
                    !standings || standingsLocked, standingsLocked ? null : standingsLockAt, null,
                    standingsLockAt, standingsLocked);
        }
        LockState knockouts = drawnState(edition, all);
        Instant next = standings && !standingsLocked && standingsLockAt != null
                && (knockouts.nextLockAt() == null || standingsLockAt.isBefore(knockouts.nextLockAt()))
                ? standingsLockAt : knockouts.nextLockAt();
        return new LockState(knockouts.mode(), knockouts.offsetMinutes(), null, List.of(), knockouts.picks(),
                knockouts.anyLocked() || standingsLocked, knockouts.fullyLocked() && (!standings || standingsLocked),
                next, knockouts.knockoutRounds(), standingsLockAt, standingsLocked);
    }

    /** Lo ya cerrado no se puede cambiar: grupos cerrados y ganadores cerrados deben coincidir con lo guardado. */
    public void requireLockedPartsUnchanged(LockState state, PredictionDataDTO saved, PredictionDataDTO incoming) {
        if (state.standingsLocked() && !Objects.equals(standingsOf(saved), standingsOf(incoming))) {
            throw BusinessException.conflict("La competición ya ha empezado: la clasificación no se puede cambiar");
        }
        Map<String, List<String>> before = saved == null || saved.getGroups() == null ? Map.of() : saved.getGroups();
        Map<String, List<String>> after = incoming.getGroups() == null ? Map.of() : incoming.getGroups();
        for (String group : state.groups()) {
            if (!Objects.equals(before.get(group), after.get(group))) {
                throw BusinessException.conflict("El grupo " + group + " ya ha empezado y no se puede cambiar");
            }
        }
        List<List<String>> old = saved == null || saved.getCustomRounds() == null ? List.of() : saved.getCustomRounds();
        List<List<String>> now = incoming.getCustomRounds() == null ? List.of() : incoming.getCustomRounds();
        for (int round = 0; round < state.picks().size(); round++) {
            for (int index = 0; index < state.picks().get(round).size(); index++) {
                if (state.pickLocked(round, index) && !Objects.equals(pick(old, round, index), pick(now, round, index))) {
                    throw BusinessException.conflict("Ese cruce ya ha empezado y no se puede cambiar");
                }
                if (state.pickLocked(round, index) && !Objects.equals(pick(saved == null ? null
                        : saved.getCustomSeriesGames(), round, index), pick(incoming.getCustomSeriesGames(), round, index))) {
                    throw BusinessException.conflict("Esa serie ya ha empezado y no se puede cambiar");
                }
            }
        }
    }

    /**
     * Copia del pronóstico de otro participante con solo lo ya cerrado: lo que sigue abierto se oculta para
     * que nadie pueda copiarlo mientras aún se puede cambiar.
     */
    public PredictionDataDTO lockedPartsOnly(LockState state, PredictionDataDTO data) {
        PredictionDataDTO copy = new PredictionDataDTO();
        copy.setUser(data.getUser());
        copy.setPrediction(data.getPrediction());
        copy.setR16(List.of());
        if (data.getGroups() != null) {
            Map<String, List<String>> groups = new java.util.LinkedHashMap<>();
            data.getGroups().forEach((group, order) -> {
                if (state.groupLocked(group)) groups.put(group, order);
            });
            copy.setGroups(groups);
        }
        List<List<String>> rounds = data.getCustomRounds() == null ? List.of() : data.getCustomRounds();
        List<List<String>> visible = new ArrayList<>();
        for (int round = 0; round < rounds.size(); round++) {
            List<String> row = new ArrayList<>();
            for (int index = 0; index < rounds.get(round).size(); index++) {
                row.add(state.pickShown(round, index) ? rounds.get(round).get(index) : null);
            }
            visible.add(row);
        }
        copy.setCustomRounds(visible);
        if (data.getCustomSeriesGames() != null) {
            List<List<Integer>> games = new ArrayList<>();
            for (int round = 0; round < data.getCustomSeriesGames().size(); round++) {
                List<Integer> row = data.getCustomSeriesGames().get(round);
                List<Integer> shown = new ArrayList<>();
                for (int index = 0; row != null && index < row.size(); index++) {
                    shown.add(state.pickLocked(round, index) ? row.get(index) : null);
                }
                games.add(shown);
            }
            copy.setCustomSeriesGames(games);
        }
        int last = rounds.size() - 1;
        copy.setChampion(last >= 0 && state.pickLocked(last, 0) ? data.getChampion() : null);
        copy.setStandings(state.standingsLocked() ? data.getStandings() : null);
        return copy;
    }

    /** Predicción de zonas sin tablas ni zonas vacías, para comparar dos versiones. */
    private static Map<String, Map<String, List<Long>>> standingsOf(PredictionDataDTO data) {
        if (data == null || data.getStandings() == null) return Map.of();
        Map<String, Map<String, List<Long>>> clean = new java.util.TreeMap<>();
        data.getStandings().forEach((table, zones) -> {
            if (zones == null) return;
            Map<String, List<Long>> filled = new java.util.TreeMap<>();
            zones.forEach((zone, teams) -> {
                if (teams != null && !teams.isEmpty()) filled.put(zone, List.copyOf(teams));
            });
            if (!filled.isEmpty()) clean.put(table, filled);
        });
        return clean;
    }

    private static <T> T pick(List<List<T>> rounds, int round, int index) {
        return rounds != null && round < rounds.size() && rounds.get(round) != null && index < rounds.get(round).size()
                ? rounds.get(round).get(index) : null;
    }

    /**
     * Primer cruce de un cuadro oficial propio que no se sortea ronda a ronda (ver
     * {@link PredictableBracket#predictionsCloseAt}); null si no aplica o aún no hay cruces definidos.
     */
    public Instant bracketClosesAt(Edition edition) {
        Competition competition = edition.getCompetition();
        if (competition == null) return null;
        return PredictableBracket.predictionsCloseAt(competition, edition.getPoolFormat(),
                matches.findByCompetitionId(competition.getId()));
    }

    /** Fecha del primer cierre en el modo {@link PredictionLockMode#FIRST_MATCH}: el primer partido con fecha. */
    public Instant firstMatchLock(Edition edition) {
        if (edition.getCompetition() == null) return null;
        return firstMatchLock(edition, matches.findByCompetitionId(edition.getCompetition().getId()));
    }

    public Instant firstMatchLockWithoutMatch(Edition edition, Long matchId) {
        return firstMatchLock(edition, matches.findByCompetitionId(edition.getCompetition().getId()).stream()
                .filter(match -> !matchId.equals(match.getId())).toList());
    }

    private static Instant firstMatchLock(Edition edition, List<Match> all) {
        // En un torneo oficial con cuadro propio cuenta su primer cruce, no la fase previa.
        Competition competition = edition.getCompetition();
        if (competition != null && competition.getOwnerLeague() == null && PredictableBracket.applies(edition)) {
            List<List<Match>> bracket = PredictableBracket.rounds(competition, all);
            all = bracket.isEmpty() ? List.of() : bracket.get(0);
        }
        return all.stream()
                .filter(match -> match.getMatchDate() != null && match.getAwayTeam() != null)
                .map(Match::getMatchDate).min(Comparator.naturalOrder())
                .map(date -> date.minus(Math.max(0, edition.getLockOffsetMinutes()), ChronoUnit.MINUTES))
                .orElse(null);
    }

    /**
     * Tras sincronizar un calendario oficial, el cierre en el primer partido de sus ligas lo sigue.
     * Solo se mueve mientras sigue en el futuro: nunca vuelve a abrir pronósticos ya cerrados. Una fecha fija de un
     * cuadro oficial solo baja, si se adelanta el primer cruce: después se predeciría con él jugado.
     */
    @Transactional
    public void refreshFirstMatchLocks(Long competitionId) {
        if (competitionId == null) return;
        List<Edition> active = editions.findByCompetitionIdAndStatus(competitionId, "ACTIVE");
        if (active == null || active.isEmpty()) return;
        Instant now = clock.instant();
        List<Match> all = matches.findByCompetitionId(competitionId);
        for (Edition edition : active) {
            boolean fixed = edition.getLockMode() == PredictionLockMode.FIXED_DATE && edition.getLockDate() != null;
            if (!fixed && edition.getLockMode() != PredictionLockMode.FIRST_MATCH) continue;
            if (edition.getLockDate() != null && !edition.getLockDate().isAfter(now)) continue;
            Instant lock = fixed ? PredictableBracket.predictionsCloseAt(edition.getCompetition(), edition.getPoolFormat(), all)
                    : firstMatchLock(edition, all);
            if (fixed && lock != null && lock.isAfter(edition.getLockDate())) continue;
            if (lock != null && !lock.equals(edition.getLockDate())) {
                edition.setLockDate(lock);
                editions.save(edition);
            }
        }
    }

    /**
     * Cruces de una ronda posterior que cierran cada hueco del cuadro: los que juega algún equipo que sale de los
     * cruces de la primera ronda de ese hueco, se hayan creado en el orden que se hayan creado. Un cruce que junta
     * equipos de dos huecos cierra los dos: en ambos se podría elegir a quien ya está jugando.
     */
    static List<List<Match>> placed(List<Match> firstRound, List<Match> created, int round, int count) {
        Map<String, Integer> origin = new HashMap<>();
        for (int index = 0; index < firstRound.size(); index++) {
            Match match = firstRound.get(index);
            if (match.getHomeTeam() != null) origin.put(match.getHomeTeam().getName(), index);
            if (match.getAwayTeam() != null) origin.put(match.getAwayTeam().getName(), index);
        }
        List<List<Match>> slots = new ArrayList<>();
        for (int slot = 0; slot < count; slot++) slots.add(new ArrayList<>());
        List<Match> unplaced = new ArrayList<>();
        for (Match match : created) {
            Set<Integer> from = new TreeSet<>();
            for (Team team : java.util.Arrays.asList(match.getHomeTeam(), match.getAwayTeam())) {
                Integer first = team == null ? null : origin.get(team.getName());
                if (first != null) from.add(first >> round);
            }
            from.forEach(slot -> slots.get(slot).add(match));
            if (from.isEmpty()) unplaced.add(match);
        }
        for (Match match : unplaced) {
            slots.stream().filter(List::isEmpty).findFirst().ifPresent(slot -> slot.add(match));
        }
        return slots;
    }

    private static boolean anyFrozen(List<Match> fixtures, Set<Long> frozen) {
        return !frozen.isEmpty() && fixtures.stream().anyMatch(match -> match != null && frozen.contains(match.getId()));
    }

    /** Cruces de una ronda cerrados con su primer partido, aunque ese se haya aplazado después. */
    private static List<Match> closed(List<Match> round, Edition edition, Instant now) {
        List<Match> ties = round.stream().filter(match -> match != null && match.getAwayTeam() != null).toList();
        List<Instant> locks = LockHistory.roundLocks(ties, edition, true);
        List<Match> closed = new ArrayList<>();
        for (int i = 0; i < ties.size(); i++) {
            if (locks.get(i) != null && !locks.get(i).isAfter(now)) closed.add(ties.get(i));
        }
        return closed;
    }

    private static boolean anyStarted(Edition edition, List<Match> fixtures, int offset, Instant now, List<Instant> upcoming) {
        boolean locked = false;
        Instant first = null;
        for (Match match : fixtures) {
            if (match == null || match.getAwayTeam() == null) continue;
            locked |= started(edition, match, offset, now);
            if (match.getMatchDate() != null) {
                Instant lock = LockHistory.ownLock(match, edition, offset);
                if (first == null || lock.isBefore(first)) first = lock;
            }
        }
        if (!locked && first != null) upcoming.add(first);
        return locked;
    }

    /**
     * Un cruce con descanso no se juega; el resto se cierra al empezar, al jugarse o al llegar su hora. Uno cancelado
     * no cierra nada antes de su hora, salvo que ya tuviera ganador o se hubiera cerrado antes: lo recuerdan sus
     * fechas ({@link Match#cancelledByProvider}).
     */
    private static boolean started(Edition edition, Match match, int offset, Instant now) {
        if (match.getAwayTeam() == null) return false;
        if (Boolean.TRUE.equals(match.getFinished())) return true;
        if (match.getStatus() == MatchStatusNormalized.CANCELLED) {
            boolean seen = match.dateChanges().stream()
                    .anyMatch(past -> !past.date().minus(offset, ChronoUnit.MINUTES).isAfter(past.changedAt()));
            if (seen || match.getWinnerTeam() != null) return true;
        } else if (match.getStatus() != null && !match.getStatus().isOpenForPrediction()) {
            return true;
        }
        if (match.getMatchDate() == null) return false;
        return !now.isBefore(LockHistory.ownLock(match, edition, offset));
    }
}
