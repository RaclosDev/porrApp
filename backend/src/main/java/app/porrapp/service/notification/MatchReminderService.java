package app.porrapp.service.notification;

import app.porrapp.service.prediction.MatchSelectionService;
import app.porrapp.service.prediction.MatchdayLock;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchDateChangeRepository;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Avisa por push, una hora antes de que cierre un partido, a quien aún no lo ha predicho en una liga
 * por jornadas (o un Gran Premio, que cierra al empezar la clasificación, en una liga de Fórmula 1). Agrupa en un solo aviso todos los partidos pendientes del usuario y no repite el aviso
 * de un mismo partido. A quien no tiene ningún dispositivo que reciba avisos se lo manda por correo
 * ({@link ReminderEmailChannel}).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MatchReminderService {

    static final Duration LEAD = Duration.ofHours(1);

    private final EditionRepository editionRepository;
    private final MatchRepository matchRepository;
    private final MembershipRepository membershipRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MatchReminderSentRepository reminderRepository;
    private final MatchDateChangeRepository matchDateChangeRepository;
    private final PushSubscriptionRepository subscriptionRepository;
    private final WebPushSender sender;
    private final ObjectMapper objectMapper;
    private final PushNotificationLogService notificationLog;
    private final MatchSelectionService matchSelectionService;
    private final ReminderEmailChannel emails;

    /**
     * Un partido que el usuario aún no ha predicho en una liga y que cierra pronto.
     *
     * @param zone la del usuario, para decirle la hora
     */
    record Pending(Long userId, League league, Match match, Instant lockAt, boolean grandPrix, ZoneId zone) {
        Pending(Long userId, League league, Match match, Instant lockAt) {
            this(userId, league, match, lockAt, false, AppTime.ZONE);
        }
    }

    @Scheduled(initialDelay = 90_000, fixedDelay = 300_000)
    @SchedulerLock(name = "matchReminders", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
    public void sendDueReminders() {
        if (!sender.isEnabled()) return;
        try {
            int sent = sendReminders(Instant.now());
            if (sent > 0) log.info("Recordatorios de predicción enviados a {} usuarios", sent);
        } catch (RuntimeException e) {
            log.error("Fallo al enviar recordatorios de predicción", e);
        }
    }

    /** @return usuarios a los que se ha entregado al menos un aviso */
    int sendReminders(Instant now) {
        Map<Long, List<Pending>> byUser = findPending(now).stream()
                .collect(Collectors.groupingBy(Pending::userId, LinkedHashMap::new, Collectors.toList()));
        if (byUser.isEmpty()) return 0;

        Map<Long, List<PushSubscription>> devices = subscriptionRepository.findByUserIdIn(byUser.keySet()).stream()
                .collect(Collectors.groupingBy(subscription -> subscription.getUser().getId()));
        int delivered = 0;
        for (Map.Entry<Long, List<Pending>> entry : byUser.entrySet()) {
            try {
                List<PushSubscription> userDevices = devices.getOrDefault(entry.getKey(), List.of());
                List<Pending> pending = entry.getValue();
                Instant firstLock = pending.stream().map(Pending::lockAt).min(Comparator.naturalOrder()).orElseThrow();
                int ttl = (int) Math.max(60, Duration.between(now, firstLock).toSeconds());
                PushMessage message = message(pending, firstLock);
                String payload = message.toJson(objectMapper);

                boolean any = false;
                boolean queued = false;
                int gone = 0;
                for (PushSubscription device : userDevices) {
                    WebPushSender.Result result = sender.send(device.getEndpoint(), device.getP256dh(), device.getAuth(),
                            payload, ttl, device.getUser().getId());
                    if (result == WebPushSender.Result.SENT) any = true;
                    if (result == WebPushSender.Result.QUEUED) queued = true;
                    if (result == WebPushSender.Result.GONE) {
                        subscriptionRepository.deleteByEndpoint(device.getEndpoint());
                        gone++;
                    }
                }
                // Sin ningún dispositivo que reciba avisos (nunca tuvo, o todos han caducado), va por correo.
                // Un fallo temporal no cuenta: ese dispositivo se reintenta en la siguiente pasada.
                boolean emailed = !any && !queued && gone == userDevices.size()
                        && emails.remind(entry.getKey(), message, now);
                // Los fallos temporales quedan pendientes por dispositivo, incluso si otro ya lo recibió.
                if (any || queued || emailed) {
                    delivered++;
                    if (any || emailed) notificationLog.record(entry.getKey(), message, now);
                    String channel = emailed ? MatchReminderSent.EMAIL : MatchReminderSent.PUSH;
                    reminderRepository.saveAll(pending.stream()
                            .map(p -> new MatchReminderSent(new MatchReminderSent.Key(p.userId(), p.match().getId()), now,
                                    channel))
                            .collect(Collectors.toMap(r -> r.getId(), r -> r, (a, b) -> a))
                            .values());
                }
            } catch (RuntimeException e) {
                // El fallo con una persona no deja sin recordatorio a las demás.
                log.error("No se pudo mandar el recordatorio de predicción al usuario {}", entry.getKey(), e);
            }
        }
        return delivered;
    }

    /** Partidos que cierran en la próxima hora sin predicción, por usuario con avisos activados. */
    List<Pending> findPending(Instant now) {
        Instant horizon = now.plus(LEAD);
        Map<Long, List<Match>> calendars = new HashMap<>();
        List<Pending> pending = new ArrayList<>();

        List<Edition> editions = new ArrayList<>(editionRepository.findActiveByPoolFormat(PoolFormat.MATCH_DAY));
        editions.addAll(editionRepository.findActiveByPoolFormat(PoolFormat.GRAND_PRIX));
        // Temporada completa con jornadas: sus partidos de la fase regular, como una liga por jornadas.
        editionRepository.findActiveByPoolFormat(PoolFormat.SEASON).stream()
                .filter(edition -> edition.playsPhase(app.porrapp.model.SeasonPhase.MATCHDAYS))
                .forEach(editions::add);
        for (Edition edition : editions) {
            try {
                League league = edition.getLeague();
                if (league == null) continue;
                if (edition.getCompetition() == null || edition.isLocked()) continue;

                List<Match> candidates;
                List<Match> calendar;
                if (MatchdayLock.needsWholeCalendar(edition)) {
                    // Con cierre por día o por jornada, un partido lejano puede cerrar con el primero de su grupo.
                    calendar = MatchSelectionService.leagueCalendar(matchSelectionService, edition,
                            id -> calendars.computeIfAbsent(id, matchRepository::findByCompetitionId));
                    candidates = calendar.stream()
                            .filter(m -> m.getMatchDate() != null && m.getMatchDate().isAfter(now)
                                    && !Boolean.TRUE.equals(m.getFinished()))
                            .toList();
                } else {
                    int offset = Math.max(0, edition.getLockOffsetMinutes());
                    Instant until = horizon.plus(offset, ChronoUnit.MINUTES);
                    candidates = MatchSelectionService.competitionIds(matchSelectionService, edition).stream()
                            .flatMap(id -> matchRepository.findUnfinishedStartingBetween(id, now, until).stream())
                            .filter(m -> MatchSelectionService.seasonMatchday(edition, m))
                            .toList();
                    calendar = candidates;
                }
                Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, candidates, calendar);
                List<Match> due = candidates.stream()
                        .filter(m -> isPredictable(m, PoolFormat.isRaceBased(edition.getPoolFormat())) && locks.containsKey(m.getId()))
                        .filter(m -> locks.get(m.getId()).isAfter(now) && !locks.get(m.getId()).isAfter(horizon))
                        .toList();
                // Solo se avisa de los partidos que entran en la liga.
                if (!due.isEmpty() && MatchSelectionService.selects(edition)) {
                    due = matchSelectionService.filter(edition, due);
                }
                if (due.isEmpty()) continue;

                List<UserAccount> members = membershipRepository.findByLeagueId(league.getId()).stream()
                        .map(Membership::getUser)
                        .filter(user -> user != null && user.isMatchRemindersEnabled())
                        .toList();
                if (members.isEmpty()) continue;

                List<Long> dueIds = due.stream().map(Match::getId).toList();
                Set<String> predicted = new HashSet<>();
                for (Object[] row : matchPredictionRepository.findPredictedUserMatchPairs(edition.getId(), dueIds)) {
                    predicted.add(row[0] + ":" + row[1]);
                }
                // Quien movió su partido ya cerrado no lo puede predecir: no se le recuerda.
                matchDateChangeRepository.findByMatchIdIn(dueIds)
                        .forEach(change -> predicted.add(change.getUserId() + ":" + change.getMatchId()));
                Set<MatchReminderSent.Key> alreadySent = new HashSet<>(reminderRepository.findKeysByMatchIdIn(dueIds));
                for (UserAccount user : members) {
                    for (Match match : due) {
                        if (predicted.contains(user.getId() + ":" + match.getId())) continue;
                        if (alreadySent.contains(new MatchReminderSent.Key(user.getId(), match.getId()))) continue;
                        pending.add(new Pending(user.getId(), league, match, locks.get(match.getId()),
                                PoolFormat.isRaceBased(edition.getPoolFormat()), user.getZone()));
                    }
                }
            } catch (RuntimeException e) {
                // Una liga con datos que no se esperan no deja sin recordatorio a las demás.
                log.error("No se pudieron calcular los recordatorios de la edición {}", edition.getId(), e);
            }
        }
        return pending;
    }

    /** Un Gran Premio no tiene equipos; un partido, mientras le falte un rival, aún no se puede predecir. */
    private static boolean isPredictable(Match match, boolean race) {
        if (match.getStatus() != null && !match.getStatus().isOpenForPrediction()) return false;
        return race || !MatchdayLock.awaitingTeams(match);
    }

    /** Aviso con título, texto y la jornada a la que lleva al pulsarlo. */
    PushMessage message(List<Pending> pending, Instant firstLock) {
        Map<Long, League> leagues = new LinkedHashMap<>();
        Set<Long> matches = new HashSet<>();
        for (Pending p : pending) {
            leagues.putIfAbsent(p.league().getId(), p.league());
            matches.add(p.match().getId());
        }
        League first = pending.stream().min(Comparator.comparing(Pending::lockAt)).orElseThrow().league();
        String hour = AppTime.hour(firstLock, pending.get(0).zone());
        String title;
        String body;
        if (pending.size() == 1) {
            Match match = pending.get(0).match();
            title = pending.get(0).grandPrix() && match.getRound() != null
                    ? "Te falta predecir el " + match.getRound()
                    : "Te falta predecir " + teamName(match.getHomeTeam()) + " – " + teamName(match.getAwayTeam());
            body = first.getName() + " · cierra a las " + hour;
        } else {
            title = "Te faltan " + pending.size() + " predicciones";
            String where = leagues.size() == 1 ? first.getName() : "En " + leagues.size() + " ligas";
            body = where + " · " + (matches.size() == 1 ? "cierra" : "la primera cierra") + " a las " + hour;
        }
        return new PushMessage(title, body, "/jornadas?group=" + first.getId(), "prediction-reminder");
    }

    private static String teamName(Team team) {
        return team == null || team.getName() == null ? "Por definir" : team.getName();
    }
}
