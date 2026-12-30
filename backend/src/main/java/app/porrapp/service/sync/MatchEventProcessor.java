package app.porrapp.service.sync;

import app.porrapp.model.Competition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Team;
import app.porrapp.model.TournamentFormat;
import app.porrapp.repository.MatchRepository;
import app.porrapp.service.notification.WebSocketService;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.sync.EspnEvent.Competitor;
import app.porrapp.service.sync.EspnEvent.MatchMetadata;
import app.porrapp.service.sync.EspnEvent.MatchStatus;
import app.porrapp.service.sync.EspnEvent.Scores;
import app.porrapp.sports.LolEsportsDataProvider;
import app.porrapp.sports.NflSchedule;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.function.Consumer;

/**
 * Guarda como {@link Match} los eventos del marcador de ESPN (los lee {@link EspnEvent} y sus equipos los pone
 * {@link EventTeams}). Solo guarda cambios reales y, cuando un partido se juega o termina, puntúa sus
 * pronósticos; el sincronizador refresca los goleadores una vez al terminar la pasada.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class MatchEventProcessor {

    private final EventTeams eventTeams;
    private final MatchRepository matchRepository;
    private final MatchPointsService matchPointsService;
    private final WebSocketService webSocketService;
    private final FightCardService fightCardService;
    private final MatchResultGuard resultGuard;

    /** Crea o actualiza el partido descrito por un evento del marcador. */
    public void process(JsonNode event, Map<String, Team> cache, SyncBatch batch) {
        String eventId = event.path("id").asText(null);
        JsonNode competition = event.path("competitions").get(0);
        if (eventId == null || competition == null) return;
        // El Clausura y el Apertura llegan juntos: cada uno va en su temporada.
        if (batch.competition != null && TournamentCalendar.isFromAnother(event, batch.competition.getSeason())) return;

        JsonNode competitors = competition.path("competitors");
        if (!competitors.isArray() || competitors.size() < 2) return;

        Competitor home = EspnEvent.findCompetitor(competitors, "home", batch.competition);
        Competitor away = EspnEvent.findCompetitor(competitors, "away", batch.competition);
        Team homeTeam = eventTeams.resolve(home, cache, batch);
        Team awayTeam = eventTeams.resolve(away, cache, batch);
        // Huecos del calendario sin ningún rival conocido: no se guardan.
        if (Team.isPlaceholder(homeTeam) && Team.isPlaceholder(awayTeam)) return;
        // Pretemporada y Pro Bowl no se pronostican.
        if (batch.competition != null && NflSchedule.isNfl(batch.competition.getExternalId())
                && NflSchedule.isExcluded(event)) return;

        MatchStatus status = EspnEvent.parseStatus(competition, EspnEvent.playsQuarters(batch.competition));
        JsonNode fight = event.path("ufc").isObject() ? event.path("ufc") : null;
        int bestOf = competition.path(LolEsportsDataProvider.BEST_OF_FIELD).asInt(0);
        save(new Incoming(eventId, homeTeam, awayTeam,
                EspnEvent.parseScores(competition, home, away, homeTeam, awayTeam, status),
                fight != null ? new int[]{0, 0} : EspnEvent.fairPlayPoints(competition, home, away,
                        TournamentFormat.of(batch.competition).tiebreak()),
                EspnEvent.parseDate(event.path("date").asText(null)), status,
                EspnEvent.metadata(event, competition, fight, batch.competition),
                bestOf > 0 ? bestOf : null, fight), batch);
    }

    /** Lo que el evento dice del partido, ya leído. */
    private record Incoming(String eventId, Team home, Team away, Scores scores, int[] fairPlay, Instant date,
                            MatchStatus status, MatchMetadata meta, Integer bestOf, JsonNode fight) {
    }

    /** Qué ha cambiado en un partido al aplicarle un evento. */
    private record Changes(boolean data, boolean clock, boolean teams, boolean winner, boolean score,
                           boolean finished, boolean status, boolean fairPlay) {
        /** Cambia algo de lo que dependen las clasificaciones o los cuadros. */
        boolean affectResults(MatchStatus status) {
            return teams || winner || finished || (status.finished() || status.live()) && (score || fairPlay);
        }
    }

    private void save(Incoming event, SyncBatch batch) {
        Match match = matchRepository.findByExternalId(event.eventId())
                .orElseGet(() -> Match.builder().externalId(event.eventId()).build());
        boolean known = match.getId() != null;
        Team previousHome = known ? match.getHomeTeam() : null;
        Team previousAway = known ? match.getAwayTeam() : null;
        MatchStatusNormalized previousStatus = match.getStatus();
        // Resultado cerrado que el proveedor contradice: se queda como estaba hasta que se confirme o lo
        // aplique el administrador.
        boolean held = known && resultGuard.holdsResult(match, event.scores().home(), event.scores().away(),
                event.scores().winner(), event.status().normalized());
        Scores scores = held ? new Scores(match.getHomeScore(), match.getAwayScore(), match.getWinnerTeam())
                : known ? keepKnownResult(match, event.scores()) : event.scores();
        MatchStatus status = held
                ? new MatchStatus(match.getStatus(), Boolean.TRUE.equals(match.getFinished()), match.getDisplayClock())
                : event.status();

        Changes changes = apply(match, event, scores, status, batch);
        if (changes.data()) {
            matchRepository.save(match);
            batch.matchesUpdated++;
            if (EventRounds.isKnockout(match.getRound())
                    && (changes.teams() || changes.finished() && match.getWinnerTeam() == null)) {
                batch.qualifiersPending = true;
            }
            // Un cancelado que vuelve a jugarse deja otra vez abierto su grupo.
            if (changes.affectResults(status) || changes.status() && previousStatus == MatchStatusNormalized.CANCELLED) {
                batch.markResultsChanged();
            }
            if (changes.score()) notifyScore(match, scores, status.normalized(), batch);
        } else if (changes.clock()) {
            matchRepository.save(match);
            batch.clockUpdated++;
        }

        // Suspendido, aplazado, cancelado, abandonado o de vuelta a «sin empezar»: los puntos provisionales dejan
        // de contar hasta que se reanude o se acabe.
        if (changes.status() && previousStatus != null && (voidsPoints(status.normalized())
                || previousStatus.isLive() && status.normalized() == MatchStatusNormalized.SCHEDULED)) {
            matchPointsService.clearMatchPoints(match);
            batch.markResultsChanged();
        }

        // Datos de pelea (método, asalto) y cambios de cartelera de la UFC, antes de puntuar.
        boolean fightResultChanged = event.fight() != null
                && fightCardService.apply(match, event.fight(), previousHome, previousAway, batch);
        if (fightResultChanged) batch.markResultsChanged();

        if (status.finished() || status.live()) {
            // El cambio de estado (empieza el partido) también cuenta: en superviviente puede cerrar
            // una jornada y eliminar a quien no eligió equipo.
            evaluateScoredMatch(match, changes.score() || changes.winner() || changes.finished() || changes.status() || fightResultChanged,
                    batch.atomic);
        }
    }

    /** Pone en el partido lo que trae el evento y dice qué ha cambiado; no guarda nada. */
    private Changes apply(Match match, Incoming event, Scores scores, MatchStatus status, SyncBatch batch) {
        Competition competition = batch.competition;
        boolean updated = match.getId() == null;
        boolean scoreChanged = !Objects.equals(match.getHomeScore(), scores.home())
                || !Objects.equals(match.getAwayScore(), scores.away());

        if (match.getCompetition() == null && competition != null) {
            match.setCompetition(competition);
            updated = true;
        }
        boolean drawn = match.getHomeTeam() != null && match.getAwayTeam() != null;
        boolean teamsChanged = setTeamIfChanged(match.getHomeTeam(), event.home(), match::setHomeTeam)
                | setTeamIfChanged(match.getAwayTeam(), event.away(), match::setAwayTeam);
        boolean winnerChanged = setTeamIfChanged(match.getWinnerTeam(), scores.winner(), match::setWinnerTeam);
        updated |= teamsChanged | winnerChanged;
        updated |= setIfChanged(match.getHomeScore(), scores.home(), match::setHomeScore);
        updated |= setIfChanged(match.getAwayScore(), scores.away(), match::setAwayScore);
        if (status.normalized() == MatchStatusNormalized.CANCELLED) match.cancelledByProvider(Instant.now());
        // Sin fecha, el partido se quedaría sin cierre: se conserva la que había.
        if (event.date() != null) {
            updated |= setIfChanged(match.getMatchDate(), event.date(), date -> {
                // Con los rivales ya conocidos se podía elegir: el cruce se queda en su sitio del cuadro.
                if (drawn && match.getBracketDate() == null) match.setBracketDate(match.getMatchDate());
                match.moveByProvider(date, Instant.now());
            });
        } else if (match.getMatchDate() != null && batch.firstTime("sin-fecha")) {
            log.error("{}: el partido {} llega sin fecha o con una ilegible; se conserva {}", batch.competitionName(),
                    event.eventId(), match.getMatchDate());
        }
        boolean finishedChanged = setIfChanged(match.getFinished(), status.finished(), match::setFinished);
        updated |= finishedChanged;
        // El reloj cambia en cada pasada mientras se juega: no cuenta como cambio de datos.
        boolean clockChanged = setIfChanged(match.getDisplayClock(), status.displayClock(), match::setDisplayClock);
        updated |= applyRound(match, event, competition);
        // Series del LoL: al mejor de 1, 3 o 5 partidas.
        if (event.bestOf() != null) updated |= setIfChanged(match.getBestOf(), event.bestOf(), match::setBestOf);
        boolean fairPlayChanged = setIfChanged(match.getHomeFairPlay(), event.fairPlay()[0], match::setHomeFairPlay)
                | setIfChanged(match.getAwayFairPlay(), event.fairPlay()[1], match::setAwayFairPlay);
        boolean statusChanged = setIfChanged(match.getStatus(), status.normalized(), match::setStatus);
        return new Changes(updated | fairPlayChanged | statusChanged, clockChanged, teamsChanged, winnerChanged,
                scoreChanged, finishedChanged, statusChanged, fairPlayChanged);
    }

    private boolean applyRound(Match match, Incoming event, Competition competition) {
        MatchMetadata meta = event.meta();
        boolean updated = meta.groupName() != null
                && setIfChanged(match.getGroupName(), meta.groupName(), match::setGroupName);
        // La ronda "group" es la de por defecto: nunca sobrescribe una ronda ya asignada. Tampoco se pisa la fecha de
        // unos cuadrangulares, que el proveedor puede dar como semifinales.
        if (meta.round() != null && !"group".equals(meta.round()) && !EventRounds.isGroupPhase(match.getRound())) {
            updated |= setIfChanged(match.getRound(), meta.round(), match::setRound);
        }
        // ESPN no da el número de jornada de las ligas: un partido nuevo hereda la numeración existente.
        if (match.getId() == null && (match.getRound() == null || match.getRound().isBlank())) {
            String matchday = inferLeagueMatchday(competition, event.date());
            if (matchday != null) match.setRound(matchday);
        }
        return updated;
    }

    /** Jornada que le toca a un partido de liga nuevo; null si su competición no numera jornadas. */
    String inferLeagueMatchday(Competition competition, Instant date) {
        if (competition == null || competition.getId() == null || date == null
                || !"LEAGUE".equalsIgnoreCase(competition.getFormatType())) {
            return null;
        }
        return EventRounds.nextMatchday(date, matchRepository.findByCompetitionIdAndRoundStartingWith(
                competition.getId(), EventRounds.MATCHDAY_PREFIX));
    }

    private void notifyScore(Match match, Scores scores, MatchStatusNormalized status, SyncBatch batch) {
        Long matchId = match.getId();
        String homeName = teamName(match.getHomeTeam());
        String awayName = teamName(match.getAwayTeam());
        Long competitionId = match.getCompetition() != null ? match.getCompetition().getId() : null;
        batch.notifyScore(() -> {
            webSocketService.evictMatches(competitionId);
            webSocketService.broadcastMatchScore(matchId, homeName, awayName,
                    scores.home(), scores.away(), status == MatchStatusNormalized.LIVE ? "IN_PLAY" : status.name());
        });
    }

    /**
     * Da ganador a las eliminatorias que el proveedor dejó sin él (global empatado que se resuelve por la
     * clasificación) en cuanto uno de los dos juega la ronda siguiente. Se llama al final de la pasada y solo
     * consulta la base de datos si en ella ha entrado un equipo en una eliminatoria o ha terminado una sin
     * ganador.
     */
    public void resolveQualifiers(SyncBatch batch) {
        if (!batch.qualifiersPending || batch.competition == null || batch.competition.getId() == null) return;
        batch.qualifiersPending = false;
        Map<Match, Team> qualifiers = KnockoutQualifiers.infer(matchRepository.findByCompetitionId(batch.competition.getId()));
        for (Map.Entry<Match, Team> qualifier : qualifiers.entrySet()) {
            Match match = qualifier.getKey();
            match.setWinnerTeam(qualifier.getValue());
            matchRepository.save(match);
            batch.matchesUpdated++;
            batch.markResultsChanged();
            log.info("{}: {} pasa la eliminatoria del partido {} por jugar la ronda siguiente",
                    batch.competitionName(), teamName(qualifier.getValue()), match.getExternalId());
        }
    }

    /**
     * Actualiza los puntos provisionales durante el partido y los definitivos al acabar.
     */
    private void evaluateScoredMatch(Match match, boolean resultChanged, boolean atomic) {
        try {
            if (resultChanged || match.isScoringPending() || matchPointsService.hasUnscoredPredictions(match.getId())) {
                log.info("Evaluando pronósticos de {} - {} ({}-{})", teamName(match.getHomeTeam()),
                        teamName(match.getAwayTeam()), match.getHomeScore(), match.getAwayScore());
                matchPointsService.evaluatePredictionsForMatch(match);
                if (match.isScoringPending()) matchRepository.setScoringPending(match.getId(), false);
            }
        } catch (Exception e) {
            if (atomic) throw new IllegalStateException("Falló la puntuación de un partido importado", e);
            log.error("Falló la evaluación de pronósticos del partido {}", match.getId(), e);
            // Los pronósticos pueden tener ya los puntos provisionales: sin la marca, la pasada siguiente no los tocaría.
            matchRepository.setScoringPending(match.getId(), true);
        }
    }

    /** Estados en los que un partido ya empezado deja de puntuar. */
    private static boolean voidsPoints(MatchStatusNormalized status) {
        return status == MatchStatusNormalized.SUSPENDED || status == MatchStatusNormalized.ABANDONED
                || status == MatchStatusNormalized.CANCELLED || status == MatchStatusNormalized.POSTPONED;
    }

    /**
     * Un marcador vacío nunca borra uno que ya existe, y en un partido terminado un ganador que no llega
     * no borra el que había con el mismo marcador.
     */
    private static Scores keepKnownResult(Match match, Scores scores) {
        boolean storedComplete = match.getHomeScore() != null && match.getAwayScore() != null;
        if (storedComplete && (scores.home() == null || scores.away() == null)) {
            return new Scores(match.getHomeScore(), match.getAwayScore(),
                    scores.winner() != null ? scores.winner() : match.getWinnerTeam());
        }
        if (scores.winner() == null && match.getWinnerTeam() != null && Boolean.TRUE.equals(match.getFinished())
                && Objects.equals(match.getHomeScore(), scores.home())
                && Objects.equals(match.getAwayScore(), scores.away())) {
            return new Scores(scores.home(), scores.away(), match.getWinnerTeam());
        }
        return scores;
    }

    private static String teamName(Team team) {
        return team != null ? team.getName() : null;
    }

    private static <T> boolean setIfChanged(T current, T value, Consumer<T> setter) {
        if (Objects.equals(current, value)) return false;
        setter.accept(value);
        return true;
    }

    /**
     * Compara equipos por id: el partido se carga en cada pasada con instancias nuevas de sus equipos,
     * distintas de las de la caché, y compararlas por referencia daría siempre un cambio.
     */
    private static boolean setTeamIfChanged(Team current, Team value, Consumer<Team> setter) {
        boolean same = current == value
                || (current != null && value != null && current.getId() != null
                        && current.getId().equals(value.getId()));
        if (same) return false;
        setter.accept(value);
        return true;
    }
}
