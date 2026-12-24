package app.porrapp.service.prediction;

import app.porrapp.service.league.LeagueService;
import app.porrapp.exception.BusinessException;
import app.porrapp.dto.MatchVotersDTO;
import app.porrapp.dto.MatchVotersDTO.Voter;
import app.porrapp.dto.MatchdayStatsDTO;
import app.porrapp.dto.MatchdayStatsDTO.MatchStats;
import app.porrapp.dto.MatchdayStatsDTO.MethodCount;
import app.porrapp.dto.MatchdayStatsDTO.ScoreCount;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Sport;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PickTally;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.scoring.LolSeriesScoring;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.TennisScoring;
import app.porrapp.util.MatchRound;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Estadísticas de las ligas por jornadas: cómo ha pronosticado la liga cada partido.
 * <p>
 * Solo agrega partidos que ya han empezado (o de una porra cerrada), con la misma regla que
 * revela los pronósticos de los demás en {@link FriendPredictionsService#getFriendPredictionsForMatch}.
 */
@Service
@RequiredArgsConstructor
public class MatchdayStatsService {

    /** Marcadores que se devuelven por partido. */
    static final int TOP_SCORES = 3;

    /** Métodos de victoria que se pueden pronosticar en una pelea de la UFC, en el orden de la pantalla. */
    private static final List<String> FIGHT_METHODS = List.of("KO_TKO", "SUBMISSION", "DECISION");

    /** Partidos por petición de votantes: los de una jornada larga caben de sobra. */
    static final int MAX_VOTER_MATCHES = 60;

    private final LeagueService leagueService;
    private final EditionRepository editionRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MembershipRepository membershipRepository;
    private final MatchRepository matchRepository;
    private final PredictionRepository predictionRepository;
    private final CustomLockService customLockService;
    private final MatchSelectionService matchSelectionService;

    @Transactional(readOnly = true)
    public MatchdayStatsDTO getStats(String email, Long groupId) {
        if (groupId == null) {
            throw BusinessException.badRequest("El grupo es obligatorio");
        }
        leagueService.assertCanView(groupId, email);

        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        if (edition == null || edition.getPoolFormat() != PoolFormat.MATCH_DAY
                && edition.getPoolFormat() != PoolFormat.SURVIVOR
                && !edition.playsPhase(app.porrapp.model.SeasonPhase.MATCHDAYS)) {
            return new MatchdayStatsDTO(0, List.of());
        }

        Instant now = Instant.now();
        boolean editionLocked = edition.isLocked();
        // Agregado en la base de datos: antes se cargaba cada pronóstico con su partido y los dos equipos para contarlos.
        Map<Long, Match> predicted = new LinkedHashMap<>();
        matchRepository.findPredictedByEditionId(edition.getId()).stream()
                .filter(match -> match.getId() != null).forEach(match -> predicted.put(match.getId(), match));
        Map<Long, Instant> lockTimes = MatchdayLock.lockTimes(edition, new ArrayList<>(predicted.values()),
                MatchdayLock.needsWholeCalendar(edition) && edition.getCompetition() != null
                        ? MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId)
                        : new ArrayList<>(predicted.values()));
        Map<Long, List<PickTally>> byMatch = new LinkedHashMap<>();
        for (PickTally tally : matchPredictionRepository.tallyByEditionId(edition.getId())) {
            Match match = predicted.get(tally.matchId());
            if (match != null && isRevealed(match, lockTimes.get(match.getId()), editionLocked, now)) {
                byMatch.computeIfAbsent(match.getId(), id -> new ArrayList<>()).add(tally);
            }
        }

        List<MatchStats> matches = byMatch.entrySet().stream()
                .map(entry -> aggregate(edition, predicted.get(entry.getKey()), entry.getValue()))
                .sorted(Comparator.comparing(MatchStats::matchDate, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(MatchStats::matchId))
                .toList();
        return new MatchdayStatsDTO(membershipRepository.countByLeagueId(groupId), matches);
    }

    /**
     * Quién ha pronosticado cada signo en los partidos pedidos cuyos pronósticos ya se ven. Los partidos
     * aún abiertos no aparecen, y solo cuentan los miembros actuales de la liga.
     */
    @Transactional(readOnly = true)
    public List<MatchVotersDTO> getVoters(String email, Long groupId, List<Long> matchIds) {
        if (groupId == null) {
            throw BusinessException.badRequest("El grupo es obligatorio");
        }
        if (matchIds == null || matchIds.isEmpty()) return List.of();
        if (matchIds.size() > MAX_VOTER_MATCHES) {
            throw BusinessException.badRequest("Demasiados partidos a la vez");
        }
        leagueService.assertCanView(groupId, email);

        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        if (edition == null) return List.of();
        // En una temporada completa los votos que se ven son los de sus jornadas (fase regular).
        if (PredictableBracket.applies(edition) && edition.getPoolFormat() != PoolFormat.SEASON) {
            return bracketVoters(edition, groupId, matchIds);
        }
        if (!PoolFormat.takesMatchPredictions(edition.getPoolFormat())) return List.of();

        List<MatchPrediction> all = matchPredictionRepository
                .findWithUserByEditionIdAndMatchIds(edition.getId(), new LinkedHashSet<>(matchIds));
        if (all.isEmpty()) return List.of();
        Set<Long> members = memberIds(groupId);
        List<Match> matches = all.stream().map(MatchPrediction::getMatch).distinct().toList();
        Map<Long, Instant> lockTimes = MatchdayLock.lockTimes(edition, matches,
                MatchdayLock.needsWholeCalendar(edition) && edition.getCompetition() != null
                        ? MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId) : matches);

        Instant now = Instant.now();
        Map<Long, Map<String, Map<Long, Voter>>> byMatch = new LinkedHashMap<>();
        for (MatchPrediction mp : all) {
            Match match = mp.getMatch();
            UserAccount user = mp.getPrediction().getUser();
            if (user == null || !members.contains(user.getId())
                    || !isRevealed(match, lockTimes.get(match.getId()), edition.isLocked(), now)) {
                continue;
            }
            boolean hasScore = mp.getHomeScore() != null && mp.getAwayScore() != null;
            String sign = hasScore ? sign(mp.getHomeScore(), mp.getAwayScore()) : normalizeSign(mp.getPredictionSign());
            if (sign == null) continue;
            byMatch.computeIfAbsent(match.getId(), id -> new HashMap<>())
                    .computeIfAbsent(sign, s -> new LinkedHashMap<>())
                    .putIfAbsent(user.getId(), voter(user, mp));
        }

        ScoringRuleSet rules = ScoringRuleSet.forEdition(edition);
        Map<Long, Match> byId = matches.stream().collect(Collectors.toMap(Match::getId, match -> match));
        List<MatchVotersDTO> result = new ArrayList<>();
        for (Long matchId : new LinkedHashSet<>(matchIds)) {
            Map<String, Map<Long, Voter>> signs = byMatch.get(matchId);
            if (signs == null) continue;
            Match match = byId.get(matchId);
            boolean scorePick = MatchPredictionService.picksScore(edition, match, rules)
                    || TennisScoring.applies(match) || LolSeriesScoring.applies(match);
            result.add(new MatchVotersDTO(matchId, voters(signs, "1"), voters(signs, "X"), voters(signs, "2"),
                    !Sport.allowsDraws(match), scorePick));
        }
        return result;
    }

    /**
     * Los miembros de la liga que ya han hecho alguna predicción en los partidos pedidos (una jornada).
     * Solo dice quién ha participado, nunca qué ha pronosticado, así que vale también antes del cierre.
     * Se limita a los miembros: quien mira una liga pública sin ser miembro no recibe la lista.
     */
    @Transactional(readOnly = true)
    public List<Voter> getParticipants(String email, Long groupId, List<Long> matchIds) {
        if (groupId == null) {
            throw BusinessException.badRequest("El grupo es obligatorio");
        }
        if (matchIds == null || matchIds.isEmpty()) return List.of();
        if (matchIds.size() > MAX_VOTER_MATCHES) {
            throw BusinessException.badRequest("Demasiados partidos a la vez");
        }
        leagueService.assertCanView(groupId, email);
        if (!leagueService.isUserMemberOrAdmin(groupId, email)) return List.of();

        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        if (edition == null || !PoolFormat.takesMatchPredictions(edition.getPoolFormat())) return List.of();

        Set<Long> members = memberIds(groupId);
        Map<Long, Voter> participants = new LinkedHashMap<>();
        for (MatchPrediction mp : matchPredictionRepository
                .findWithUserByEditionIdAndMatchIds(edition.getId(), new LinkedHashSet<>(matchIds))) {
            UserAccount user = mp.getPrediction().getUser();
            boolean predicted = (mp.getHomeScore() != null && mp.getAwayScore() != null)
                    || normalizeSign(mp.getPredictionSign()) != null;
            if (user != null && predicted && members.contains(user.getId())) {
                participants.putIfAbsent(user.getId(), voter(user));
            }
        }
        return participants.values().stream()
                .sorted(Comparator.comparing(Voter::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    /**
     * En las ligas de cuadro cada miembro elige quién gana cada cruce: aparece bajo el equipo que pasa
     * en su cuadro. Solo se ven los cruces cuyo pronóstico ya está cerrado, como en el cuadro de los demás.
     */
    private List<MatchVotersDTO> bracketVoters(Edition edition, Long groupId, List<Long> matchIds) {
        List<Match> all = matchRepository.findByCompetitionId(edition.getCompetition().getId());
        Map<Long, int[]> positions = new HashMap<>();
        Map<Long, Match> byId = new HashMap<>();
        if (DrawnKnockout.applies(edition)) {
            // Cada partido de un cruce (ida y vuelta) muestra quién eligió a cada equipo para pasar.
            List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(edition, all);
            for (int round = 0; round < rounds.size(); round++) {
                List<DrawnKnockout.Tie> ties = rounds.get(round).ties();
                for (int index = 0; index < ties.size(); index++) {
                    for (Match leg : ties.get(index).legs()) {
                        positions.put(leg.getId(), new int[]{round, index});
                        byId.put(leg.getId(), leg);
                    }
                }
            }
        } else {
            List<List<Match>> rounds = PredictableBracket.rounds(edition.getCompetition(), all);
            List<Match> first = rounds.isEmpty() ? List.of() : rounds.get(0);
            for (int round = 0, count = first.size(); round < rounds.size(); round++, count = (count + 1) / 2) {
                // La casilla de un cruce sale de dónde vienen sus equipos, como en el cierre, no de cuándo se creó.
                List<List<Match>> slots = round == 0 ? first.stream().map(List::of).toList()
                        : CustomLockService.placed(first, rounds.get(round), round, count);
                for (int index = 0; index < slots.size(); index++) {
                    for (Match match : slots.get(index)) {
                        positions.putIfAbsent(match.getId(), new int[]{round, index});
                        byId.put(match.getId(), match);
                    }
                }
            }
        }
        CustomLockService.LockState lock = customLockService.state(edition);
        List<Match> requested = new ArrayList<>();
        for (Long matchId : new LinkedHashSet<>(matchIds)) {
            int[] at = positions.get(matchId);
            if (at == null) continue;
            Match match = byId.get(matchId);
            if (match.getHomeTeam() == null || match.getAwayTeam() == null) continue;
            // Que el cruce haya empezado no basta: con una fecha fija posterior, el cuadro aún se puede cambiar.
            if (edition.isLocked() || lock.fullyLocked() || lock.pickLocked(at[0], at[1])) {
                requested.add(match);
            }
        }
        if (requested.isEmpty()) return List.of();

        Set<Long> members = memberIds(groupId);
        List<Prediction> predictions = predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId).stream()
                .filter(p -> p.getEdition() != null && edition.getId().equals(p.getEdition().getId()))
                .filter(p -> p.getUser() != null && members.contains(p.getUser().getId()))
                .filter(p -> p.getBracketData() != null && p.getBracketData().getCustomRounds() != null)
                .toList();

        List<MatchVotersDTO> result = new ArrayList<>();
        for (Match match : requested) {
            int[] at = positions.get(match.getId());
            String home = match.getHomeTeam().getName();
            String away = match.getAwayTeam().getName();
            Map<String, Map<Long, Voter>> sides = new HashMap<>();
            for (Prediction prediction : predictions) {
                String side = bracketSide(prediction.getBracketData().getCustomRounds(), at[0], at[1], home, away);
                if (side == null) continue;
                UserAccount user = prediction.getUser();
                sides.computeIfAbsent(side, s -> new LinkedHashMap<>()).putIfAbsent(user.getId(), voter(user));
            }
            if (!sides.isEmpty()) {
                result.add(new MatchVotersDTO(match.getId(), voters(sides, "1"), List.of(), voters(sides, "2"),
                        true, false));
            }
        }
        return result;
    }

    /**
     * El lado que pasa en un cuadro pronosticado: el elegido en esa misma casilla o, si el cuadro del
     * miembro llegó a la ronda por otro camino, el único de los dos que tenga pasando en esa ronda.
     */
    static String bracketSide(List<List<String>> picks, int round, int index, String home, String away) {
        if (round >= picks.size() || picks.get(round) == null) return null;
        List<String> roundPicks = picks.get(round);
        String pick = index < roundPicks.size() ? roundPicks.get(index) : null;
        if (home.equals(pick)) return "1";
        if (away.equals(pick)) return "2";
        boolean homeAdvances = roundPicks.contains(home);
        boolean awayAdvances = roundPicks.contains(away);
        if (homeAdvances == awayAdvances) return null;
        return homeAdvances ? "1" : "2";
    }

    private Set<Long> memberIds(Long groupId) {
        Set<Long> members = new HashSet<>();
        for (Membership membership : membershipRepository.findByLeagueId(groupId)) {
            if (membership.getUser() != null) members.add(membership.getUser().getId());
        }
        return members;
    }

    private static Voter voter(UserAccount user) {
        return new Voter(user.getId(),
                user.getParticipantName() != null ? user.getParticipantName() : "Anónimo", user.getAvatarUrl());
    }

    /** Con el detalle de su pronóstico: solo para partidos cuyos pronósticos ya se ven. */
    private static Voter voter(UserAccount user, MatchPrediction pick) {
        Voter voter = voter(user);
        return new Voter(voter.userId(), voter.name(), voter.avatarUrl(), pick.getHomeScore(), pick.getAwayScore(),
                pick.getPredictedMethod(), pick.getPredictedRound());
    }

    private static List<Voter> voters(Map<String, Map<Long, Voter>> signs, String sign) {
        return signs.getOrDefault(sign, Map.of()).values().stream()
                .sorted(Comparator.comparing(Voter::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    /** Los pronósticos de un partido se ven cuando se cierran, termina el partido o se cierra la porra. */
    static boolean isRevealed(Match match, Instant lockAt, boolean editionLocked, Instant now) {
        return editionLocked
                || Boolean.TRUE.equals(match.getFinished())
                || (match.getStatus() != null && !match.getStatus().isOpenForPrediction())
                || (lockAt != null && !lockAt.isAfter(now));
    }

    private static MatchStats aggregate(Edition edition, Match match, List<PickTally> tallies) {
        Sport sport = match.getCompetition() != null ? match.getCompetition().rulesSport() : null;
        String realSign = result(match, sport);
        boolean finished = realSign != null;

        int predictions = 0;
        int homeWins = 0;
        int draws = 0;
        int awayWins = 0;
        int exactHits = 0;
        int signHits = 0;
        Map<String, ScoreCount> scores = new LinkedHashMap<>();
        Map<String, Integer> methods = new LinkedHashMap<>();
        for (PickTally tally : tallies) {
            int count = (int) tally.count();
            predictions += count;
            String method = tally.method();
            if (method != null && FIGHT_METHODS.contains(method)) methods.merge(method, count, Integer::sum);
            boolean hasScore = tally.homeScore() != null && tally.awayScore() != null;
            String sign = hasScore ? sign(tally.homeScore(), tally.awayScore()) : normalizeSign(tally.sign());
            if ("1".equals(sign)) homeWins += count;
            else if ("X".equals(sign)) draws += count;
            else if ("2".equals(sign)) awayWins += count;

            if (hasScore) {
                scores.merge(tally.homeScore() + "-" + tally.awayScore(),
                        new ScoreCount(tally.homeScore(), tally.awayScore(), count),
                        (a, b) -> new ScoreCount(a.home(), a.away(), a.count() + b.count()));
                if (finished && tally.homeScore().equals(match.getHomeScore())
                        && tally.awayScore().equals(match.getAwayScore())) {
                    exactHits += count;
                }
            }
            if (realSign != null && realSign.equals(sign)) signHits += count;
        }

        List<ScoreCount> topScores = scores.values().stream()
                .sorted(Comparator.comparingInt(ScoreCount::count).reversed()
                        .thenComparingInt(ScoreCount::home)
                        .thenComparingInt(ScoreCount::away))
                .limit(TOP_SCORES)
                .toList();

        return new MatchStats(
                match.getId(),
                MatchRound.label(edition, match),
                match.getMatchDate(),
                teamName(match.getHomeTeam()),
                teamName(match.getAwayTeam()),
                match.getHomeTeam() != null ? match.getHomeTeam().getLogoUrl() : null,
                match.getAwayTeam() != null ? match.getAwayTeam().getLogoUrl() : null,
                finished,
                match.getStatus() != null && match.getStatus().isLive(),
                match.getHomeScore(),
                match.getAwayScore(),
                predictions,
                homeWins,
                draws,
                awayWins,
                topScores,
                finished ? exactHits : null,
                finished ? signHits : null,
                methods.entrySet().stream()
                        .map(entry -> new MethodCount(entry.getKey(), entry.getValue()))
                        .sorted(Comparator.comparingInt(MethodCount::count).reversed()
                                .thenComparing(count -> FIGHT_METHODS.indexOf(count.method())))
                        .toList(),
                sport != null ? sport.name() : null,
                realSign);
    }

    /** El signo de un partido terminado; null si no ha acabado o no se sabe quién ganó. */
    private static String result(Match match, Sport sport) {
        if (sport == Sport.TENNIS) return TennisScoring.winnerSign(match);
        return Boolean.TRUE.equals(match.getFinished()) && match.getHomeScore() != null && match.getAwayScore() != null
                ? sign(match.getHomeScore(), match.getAwayScore()) : null;
    }

    private static String sign(int home, int away) {
        return home > away ? "1" : home == away ? "X" : "2";
    }

    private static String normalizeSign(String sign) {
        if (sign == null) return null;
        String s = sign.trim().toUpperCase();
        return "1".equals(s) || "X".equals(s) || "2".equals(s) ? s : null;
    }

    private static String teamName(Team team) {
        return team != null ? team.getName() : Team.PLACEHOLDER_NAME;
    }
}
