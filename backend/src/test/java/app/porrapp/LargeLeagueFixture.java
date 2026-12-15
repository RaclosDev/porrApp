package app.porrapp;

import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueSetup;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.league.NewLeague;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Ligas de porra de cualquier tamaño para medir cuánto cuestan las operaciones que crecen con ella: una
 * competición propia con {@code matches} partidos ya jugados (2-1 el local), una liga sobre ella y
 * {@code members} miembros con un pronóstico en cada partido. El pronóstico de cada miembro en cada partido
 * es de un tipo según {@code (miembro + partido) % 3}: marcador exacto (2-1), signo acertado (1-0) o fallo (0-1).
 */
final class LargeLeagueFixture {

    /** Una liga sembrada: sus ids y el correo de quien la administra. */
    record Seeded(League league, Competition competition, Edition edition, String adminEmail, List<Match> matches,
                  List<Match> upcoming, List<UserAccount> members) {
    }

    private final CompetitionRepository competitions;
    private final TeamRepository teams;
    private final MatchRepository matches;
    private final UserAccountRepository users;
    private final MembershipRepository memberships;
    private final EditionRepository editions;
    private final PredictionRepository predictions;
    private final MatchPredictionRepository matchPredictions;
    private final LeagueSetupService leagueSetupService;

    LargeLeagueFixture(CompetitionRepository competitions, TeamRepository teams, MatchRepository matches,
                       UserAccountRepository users, MembershipRepository memberships, EditionRepository editions,
                       PredictionRepository predictions, MatchPredictionRepository matchPredictions,
                       LeagueSetupService leagueSetupService) {
        this.competitions = competitions;
        this.teams = teams;
        this.matches = matches;
        this.users = users;
        this.memberships = memberships;
        this.editions = editions;
        this.predictions = predictions;
        this.matchPredictions = matchPredictions;
        this.leagueSetupService = leagueSetupService;
    }

    Seeded league(int members, int matchCount) {
        return league(members, matchCount, 0, null, 0);
    }

    /**
     * Como {@link #league(int, int)}, con {@code upcoming} partidos por jugar en la próxima semana (todos de la
     * misma jornada) y, si hay {@code extra}, ese usuario más en la liga: pronostica los partidos jugados y los
     * {@code extraPredictedUpcoming} primeros por jugar.
     */
    Seeded league(int members, int matchCount, int upcoming, UserAccount extra, int extraPredictedUpcoming) {
        String key = UUID.randomUUID().toString().substring(0, 8);
        Competition competition = competitions.save(Competition.builder().name("Liga " + key)
                .externalId("big." + key).build());
        Team home = teams.save(Team.builder().name("Local " + key).competition(competition).build());
        Team away = teams.save(Team.builder().name("Visitante " + key).competition(competition).build());
        // A microsegundos: lo que guarda PostgreSQL, para poder comparar fechas leídas con las sembradas.
        Instant first = Instant.now().minus(60, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS);
        List<Match> calendar = new ArrayList<>();
        for (int i = 0; i < matchCount; i++) {
            calendar.add(Match.builder().competition(competition).homeTeam(home).awayTeam(away)
                    .round("Jornada " + (i / 10 + 1)).matchDate(first.plus(i, ChronoUnit.HOURS))
                    .finished(true).homeScore(2).awayScore(1).status(MatchStatusNormalized.FINISHED)
                    .externalId("big-" + UUID.randomUUID()).build());
        }
        List<Match> toPlay = new ArrayList<>();
        Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS);
        for (int i = 0; i < upcoming; i++) {
            toPlay.add(Match.builder().competition(competition).homeTeam(home).awayTeam(away)
                    .round("Jornada 99").matchDate(tomorrow.plus(i, ChronoUnit.HOURS))
                    .finished(false).status(MatchStatusNormalized.SCHEDULED)
                    .externalId("big-" + UUID.randomUUID()).build());
        }
        calendar = matches.saveAll(calendar);
        toPlay = matches.saveAll(toPlay);

        List<UserAccount> accounts = new ArrayList<>();
        for (int i = 0; i < members; i++) accounts.add(user("Miembro " + key + " " + i));
        UserAccount admin = accounts.get(0);
        League league = leagueSetupService.create(new NewLeague("Peña " + key, admin.getGoogleEmail(),
                competition.getId(), PoolFormat.MATCH_DAY, false, null, null), LeagueSetup.NONE);
        Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
        for (int member = 0; member < members; member++) {
            UserAccount account = accounts.get(member);
            if (member > 0) {
                memberships.save(Membership.builder()
                        .id(new Membership.MembershipId(account.getId(), league.getId()))
                        .user(account).league(league).role("MEMBER").build());
            }
            Prediction prediction = predictions.save(Prediction.builder().user(account).edition(edition)
                    .name(account.getParticipantName()).build());
            List<MatchPrediction> picks = new ArrayList<>();
            for (int i = 0; i < calendar.size(); i++) {
                int kind = (member + i) % 3;
                int[] score = kind == 0 ? new int[]{2, 1} : kind == 1 ? new int[]{1, 0} : new int[]{0, 1};
                picks.add(MatchPrediction.builder().prediction(prediction).match(calendar.get(i))
                        .homeScore(score[0]).awayScore(score[1])
                        .predictionSign(score[0] > score[1] ? "1" : "2").build());
            }
            matchPredictions.saveAll(picks);
        }
        if (extra != null) {
            memberships.save(Membership.builder()
                    .id(new Membership.MembershipId(extra.getId(), league.getId()))
                    .user(extra).league(league).role("MEMBER").build());
            Prediction prediction = predictions.save(Prediction.builder().user(extra).edition(edition)
                    .name(extra.getParticipantName()).build());
            List<MatchPrediction> picks = new ArrayList<>();
            for (Match match : calendar) {
                picks.add(MatchPrediction.builder().prediction(prediction).match(match)
                        .homeScore(2).awayScore(1).predictionSign("1").build());
            }
            for (int i = 0; i < Math.min(extraPredictedUpcoming, toPlay.size()); i++) {
                picks.add(MatchPrediction.builder().prediction(prediction).match(toPlay.get(i))
                        .homeScore(1).awayScore(0).predictionSign("1").build());
            }
            matchPredictions.saveAll(picks);
        }
        return new Seeded(league, competition, edition, admin.getGoogleEmail(), calendar, toPlay, accounts);
    }

    UserAccount user(String name) {
        return users.save(UserAccount.builder().googleEmail("big-" + UUID.randomUUID() + "@test.invalid")
                .googleName(name).participantName(name).build());
    }
}
