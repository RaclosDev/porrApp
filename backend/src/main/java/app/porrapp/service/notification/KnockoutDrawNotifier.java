package app.porrapp.service.notification;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.service.prediction.DrawnKnockout;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Avisa de que ya se puede pronosticar una ronda de unas eliminatorias que se sortean ronda a ronda
 * (Champions, Copa del Rey, playoffs de la NBA): en cuanto se conocen todos sus cruces, a quien aún no ha
 * elegido quién pasa en todos. Sin este aviso nadie se enteraba del sorteo hasta el recordatorio de una hora
 * antes del cierre. Se manda una vez por persona y ronda, juntando todas sus ligas, y va por correo a quien
 * no tiene ningún dispositivo que reciba avisos.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class KnockoutDrawNotifier {

    /** Clase del aviso guardado: una por ronda, con el primer partido de la ronda. */
    static final String KIND = "KNOCKOUT_DRAW";

    /**
     * Con menos margen hasta el cierre ya basta el recordatorio de una hora antes
     * ({@link KnockoutReminderService}): dos avisos seguidos sobran.
     */
    static final Duration MIN_NOTICE = Duration.ofHours(3);

    /** Quien acaba de crear la liga ya ve la ronda abierta: no se le avisa del sorteo. */
    static final Duration NEW_LEAGUE = Duration.ofHours(1);

    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("EEEE d 'a las' HH:mm",
            Locale.forLanguageTag("es-ES")).withZone(AppTime.ZONE);

    private final EditionRepository editionRepository;
    private final MatchRepository matchRepository;
    private final MatchReminderSentRepository reminderRepository;
    private final KnockoutReminderService knockouts;
    private final ReminderDelivery delivery;

    /** Una ronda recién sorteada que el usuario aún no ha completado en una liga. */
    record Pending(Long userId, League league, String round, boolean series, Long firstMatchId, Instant lockAt) {}

    @Scheduled(initialDelay = 180_000, fixedDelay = 600_000)
    @SchedulerLock(name = "knockoutDrawNotices", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
    public void sendDueNotices() {
        if (!delivery.enabled()) return;
        try {
            int sent = sendNotices(Instant.now());
            if (sent > 0) log.info("Avisos de ronda sorteada enviados a {} usuarios", sent);
        } catch (RuntimeException e) {
            log.error("Fallo al enviar avisos de ronda sorteada", e);
        }
    }

    /** @return usuarios a los que se ha entregado al menos un aviso */
    int sendNotices(Instant now) {
        Map<Long, List<Pending>> byUser = findPending(now).stream()
                .collect(Collectors.groupingBy(Pending::userId, LinkedHashMap::new, Collectors.toList()));
        if (byUser.isEmpty()) return 0;

        Map<Long, List<PushSubscription>> devices = delivery.devicesOf(byUser.keySet());
        int delivered = 0;
        for (Map.Entry<Long, List<Pending>> entry : byUser.entrySet()) {
            try {
                List<Pending> pending = entry.getValue();
                Instant firstLock = pending.stream().map(Pending::lockAt).min(Comparator.naturalOrder()).orElseThrow();
                int ttl = (int) Math.max(60, Duration.between(now, firstLock).toSeconds());
                ReminderDelivery.Outcome outcome = delivery.deliver(entry.getKey(),
                        devices.getOrDefault(entry.getKey(), List.of()), message(pending), ttl, now);
                if (!outcome.delivered()) continue;
                delivered++;
                reminderRepository.saveAll(pending.stream()
                        .map(p -> new MatchReminderSent(new MatchReminderSent.Key(p.userId(), p.firstMatchId(), KIND),
                                now, outcome.channel()))
                        .collect(Collectors.toMap(MatchReminderSent::getId, r -> r, (a, b) -> a))
                        .values());
            } catch (RuntimeException e) {
                log.error("No se pudo mandar el aviso de ronda sorteada al usuario {}", entry.getKey(), e);
            }
        }
        return delivered;
    }

    /** Rondas recién sorteadas sin completar, por usuario con avisos activados y liga. */
    List<Pending> findPending(Instant now) {
        // Los cruces de la NBA se conocen de madrugada: el aviso espera a la mañana.
        if (QuietHours.isQuiet(now)) return List.of();
        Map<Long, List<Match>> calendars = new HashMap<>();
        List<Pending> pending = new ArrayList<>();
        List<Edition> editions = new ArrayList<>(editionRepository.findActiveByPoolFormat(PoolFormat.KNOCKOUTS_ONLY));
        // Temporada completa: sus eliminatorias, si las juega (DrawnKnockout.applies lo comprueba).
        editions.addAll(editionRepository.findActiveByPoolFormat(PoolFormat.SEASON));
        for (Edition edition : editions) {
            try {
                League league = edition.getLeague();
                if (league == null || !DrawnKnockout.applies(edition) || edition.isLocked()) continue;
                if (edition.getCreatedAt() != null && edition.getCreatedAt().isAfter(now.minus(NEW_LEAGUE))) continue;
                List<Match> calendar = calendars.computeIfAbsent(edition.getCompetition().getId(),
                        matchRepository::findByCompetitionId);
                List<Open> open = openRounds(edition, DrawnKnockout.rounds(edition, calendar), now);
                if (open.isEmpty()) continue;

                List<UserAccount> members = knockouts.remindedMembers(league);
                if (members.isEmpty()) continue;
                Map<Long, PredictionDataDTO> picks = knockouts.picks(edition);
                Set<MatchReminderSent.Key> alreadySent = new HashSet<>(reminderRepository.findKeysByMatchIdIn(
                        open.stream().map(Open::firstMatchId).toList()));
                boolean series = DrawnKnockout.playsSeries(edition);
                for (UserAccount user : members) {
                    for (Open round : open) {
                        if (alreadySent.contains(new MatchReminderSent.Key(user.getId(), round.firstMatchId(), KIND))) {
                            continue;
                        }
                        if (complete(picks.get(user.getId()), round.index(), round.ties())) continue;
                        pending.add(new Pending(user.getId(), league, round.key(), series, round.firstMatchId(),
                                round.lockAt()));
                    }
                }
            } catch (RuntimeException e) {
                log.error("No se pudieron calcular los avisos de ronda sorteada de la edición {}", edition.getId(), e);
            }
        }
        return pending;
    }

    /** Ronda con todos sus cruces conocidos, que cierra dentro de más de {@link #MIN_NOTICE}. */
    record Open(int index, String key, int ties, Long firstMatchId, Instant lockAt) {}

    /**
     * Rondas sorteadas del todo (todos los cruces que tiene la ronda, con sus dos equipos) que aún no han
     * empezado a cerrar y cierran con margen. Cierran con su primer cruce, también con cierre por partido: el
     * aviso dice cuándo cierra lo primero.
     */
    static List<Open> openRounds(Edition edition, List<DrawnKnockout.Round> rounds, Instant now) {
        Duration offset = Duration.ofMinutes(Math.max(0, edition.getLockOffsetMinutes()));
        List<Open> open = new ArrayList<>();
        for (int index = 0; index < rounds.size(); index++) {
            DrawnKnockout.Round round = rounds.get(index);
            if (!fullyDrawn(round)) continue;
            Instant start = KnockoutReminderService.roundStart(round);
            if (start == null) continue;
            Instant lockAt = start.minus(offset);
            if (!lockAt.isAfter(now.plus(MIN_NOTICE))) continue;
            Long firstMatchId = round.ties().stream().flatMap(tie -> tie.legs().stream()).map(Match::getId)
                    .filter(Objects::nonNull).min(Long::compareTo).orElse(null);
            if (firstMatchId == null) continue;
            open.add(new Open(index, round.key(), round.ties().size(), firstMatchId, lockAt));
        }
        return open;
    }

    /**
     * Todos los cruces de la ronda conocidos. En la NBA cada serie se abre por su cuenta
     * ({@link DrawnKnockout.Round#drawn}), pero el aviso espera a que estén todas: si no, avisaría de la
     * primera ronda en mitad del play-in.
     */
    static boolean fullyDrawn(DrawnKnockout.Round round) {
        return !round.ties().isEmpty() && round.ties().size() >= round.expectedTies()
                && round.ties().stream().allMatch(DrawnKnockout.Tie::drawn);
    }

    /** El usuario ya ha elegido quién pasa en todos los cruces de la ronda. */
    private static boolean complete(PredictionDataDTO data, int round, int ties) {
        for (int index = 0; index < ties; index++) {
            if (!KnockoutReminderService.picked(data, round, index)) return false;
        }
        return true;
    }

    /** Aviso con título, texto y la predicción a la que lleva al pulsarlo. */
    PushMessage message(List<Pending> pending) {
        Pending first = pending.stream().min(Comparator.comparing(Pending::lockAt)).orElseThrow();
        long leagues = pending.stream().map(p -> p.league().getId()).distinct().count();
        String round = first.series() ? DrawnKnockout.seriesTitle(first.round()) : DrawnKnockout.title(first.round());
        // No todas las rondas se sortean (los cuartos de la Champions salen del cuadro): se habla de cruces.
        String title = round + (!first.series() && "final".equals(first.round())
                ? ": ya están los finalistas" : ": ya están los cruces");
        String where = leagues == 1 ? first.league().getName() : "En " + leagues + " ligas";
        String body = where + " · elige quién pasa antes del " + WHEN.format(first.lockAt());
        return new PushMessage(title, body, "/prediction?group=" + first.league().getId(), "knockout-draw");
    }
}
