package app.porrapp.service.notification;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchDateChange;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchDateChangeRepository;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.service.prediction.CustomLockService;
import app.porrapp.service.prediction.LockHistory;
import app.porrapp.service.prediction.DrawnKnockout;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Avisa, una hora antes de que cierre una eliminatoria sorteada (un cruce de la Champions o la Copa del Rey,
 * una serie de los playoffs de la NBA), a quien aún no ha elegido quién pasa en su liga. Es el equivalente
 * del aviso de partidos de las ligas por jornadas: agrupa en un solo aviso todo lo pendiente del usuario, va
 * por correo a quien no tiene ningún dispositivo que reciba avisos y no repite el aviso de una misma
 * eliminatoria (se guarda con su primer partido). También a quien le falta la porra de un cuadro que se rellena
 * entero (torneo propio, Mundial, Worlds), antes de cada cierre que le afecta.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class KnockoutReminderService {

    static final Duration LEAD = MatchReminderService.LEAD;

    private final EditionRepository editionRepository;
    private final MatchRepository matchRepository;
    private final MembershipRepository membershipRepository;
    private final PredictionRepository predictionRepository;
    private final MatchReminderSentRepository reminderRepository;
    private final ReminderDelivery delivery;
    private final CustomLockService lockService;
    private final MatchDateChangeRepository matchDateChangeRepository;

    /**
     * Una eliminatoria que el usuario aún no ha pronosticado en una liga y que cierra pronto.
     *
     * @param tie       null en un cuadro que se rellena entero: falta la porra, no una eliminatoria suelta
     * @param firstGame partido con el que se guarda el aviso
     * @param series    serie de la NBA (al mejor de 7), no un cruce de fútbol
     * @param kind      con qué clase de aviso se guarda ({@link MatchReminderSent})
     * @param zone      la del usuario, para decirle la hora
     */
    record Pending(Long userId, League league, DrawnKnockout.Tie tie, Match firstGame, Instant lockAt, boolean series,
                   String kind, ZoneId zone) {
        Pending(Long userId, League league, DrawnKnockout.Tie tie, Match firstGame, Instant lockAt, boolean series) {
            this(userId, league, tie, firstGame, lockAt, series, MatchReminderSent.MATCH, AppTime.ZONE);
        }

        Pending(Long userId, League league, DrawnKnockout.Tie tie, Instant lockAt, boolean series) {
            this(userId, league, tie, tie.legs().get(0), lockAt, series);
        }
    }

    @Scheduled(initialDelay = 120_000, fixedDelay = 300_000)
    @SchedulerLock(name = "knockoutReminders", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
    public void sendDueReminders() {
        if (!delivery.enabled()) return;
        try {
            int sent = sendReminders(Instant.now());
            if (sent > 0) log.info("Recordatorios de eliminatorias enviados a {} usuarios", sent);
        } catch (RuntimeException e) {
            log.error("Fallo al enviar recordatorios de eliminatorias", e);
        }
    }

    /** @return usuarios a los que se ha entregado al menos un aviso */
    int sendReminders(Instant now) {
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
                        devices.getOrDefault(entry.getKey(), List.of()), message(pending, firstLock), ttl, now);
                // Los fallos temporales quedan pendientes por dispositivo, incluso si otro ya lo recibió.
                if (!outcome.delivered()) continue;
                delivered++;
                reminderRepository.saveAll(pending.stream()
                        .map(p -> new MatchReminderSent(new MatchReminderSent.Key(p.userId(), p.firstGame().getId(), p.kind()),
                                now, outcome.channel()))
                        .collect(Collectors.toMap(MatchReminderSent::getId, r -> r, (a, b) -> a))
                        .values());
            } catch (RuntimeException e) {
                // El fallo con una persona no deja sin recordatorio a las demás.
                log.error("No se pudo mandar el recordatorio de eliminatorias al usuario {}", entry.getKey(), e);
            }
        }
        return delivered;
    }

    /** Eliminatorias que cierran en la próxima hora sin elección, por usuario con avisos activados. */
    List<Pending> findPending(Instant now) {
        Instant horizon = now.plus(LEAD);
        Map<Long, List<Match>> calendars = new HashMap<>();
        List<Pending> pending = new ArrayList<>();

        List<Edition> editions = new ArrayList<>(editionRepository.findActiveByPoolFormat(PoolFormat.KNOCKOUTS_ONLY));
        // Temporada completa: sus eliminatorias, si las juega (DrawnKnockout.applies lo comprueba).
        editions.addAll(editionRepository.findActiveByPoolFormat(PoolFormat.SEASON));
        editionRepository.findActiveByPoolFormat(PoolFormat.FULL_BRACKET).stream()
                .filter(KnockoutReminderService::wholeBracket).forEach(editions::add);
        for (Edition edition : editions) {
            try {
                League league = edition.getLeague();
                if (league != null && wholeBracket(edition)) {
                    pending.addAll(wholePending(edition, calendars, now, horizon));
                    continue;
                }
                if (league == null || !DrawnKnockout.applies(edition) || edition.isLocked()) continue;
                List<Match> calendar = calendars.computeIfAbsent(edition.getCompetition().getId(),
                        matchRepository::findByCompetitionId);
                List<Due> due = dueTies(edition, DrawnKnockout.rounds(edition, calendar), now, horizon);
                if (due.isEmpty()) continue;

                List<UserAccount> members = remindedMembers(league);
                if (members.isEmpty()) continue;

                Map<Long, PredictionDataDTO> picks = picks(edition);
                Set<MatchReminderSent.Key> alreadySent = new HashSet<>(reminderRepository.findKeysByMatchIdIn(
                        due.stream().map(item -> item.tie().legs().get(0).getId()).toList()));
                boolean series = DrawnKnockout.playsSeries(edition);
                for (UserAccount user : members) {
                    for (Due item : due) {
                        if (picked(picks.get(user.getId()), item.round(), item.index())) continue;
                        Long firstGame = item.tie().legs().get(0).getId();
                        if (alreadySent.contains(new MatchReminderSent.Key(user.getId(), firstGame))) continue;
                        pending.add(new Pending(user.getId(), league, item.tie(), item.tie().legs().get(0), item.lockAt(),
                                series, MatchReminderSent.MATCH, user.getZone()));
                    }
                }
            } catch (RuntimeException e) {
                // Una liga con datos que no se esperan no deja sin recordatorio a las demás.
                log.error("No se pudieron calcular los recordatorios de eliminatorias de la edición {}", edition.getId(), e);
            }
        }
        return pending;
    }

    /** Torneo propio o cuadro oficial que no se sortea (Mundial, Worlds): su porra se rellena entera, no cruce a cruce. */
    private static boolean wholeBracket(Edition edition) {
        return edition.getPoolFormat() != PoolFormat.SEASON
                && (ownTournament(edition) || !DrawnKnockout.applies(edition));
    }

    private static boolean ownTournament(Edition edition) {
        return edition.getCompetition().getOwnerLeague() != null;
    }

    /** Porras de un cuadro que se rellena entero a las que les falta algo de lo que se cierra en la próxima hora. */
    private List<Pending> wholePending(Edition edition, Map<Long, List<Match>> calendars, Instant now, Instant horizon) {
        // Un torneo oficial tiene muchas ligas: si cierra a una hora fija, no se pide nada hasta que toca.
        if (!ownTournament(edition) && (edition.getLockMode() == null || !edition.getLockMode().progressive())
                && (edition.getLockDate() == null || !edition.getLockDate().isAfter(now) || edition.getLockDate().isAfter(horizon))) {
            return List.of();
        }
        List<Match> all = calendars.computeIfAbsent(edition.getCompetition().getId(), matchRepository::findByCompetitionId);
        Instant lockAt = lockService.stateAt(edition, all, Set.of(), now).nextLockAt();
        if (lockAt == null || !lockAt.isAfter(now) || lockAt.isAfter(horizon)) return List.of();
        List<UserAccount> members = remindedMembers(edition.getLeague());
        if (members.isEmpty()) return List.of();

        CustomLockService.LockState closing = lockService.stateAt(edition, all, Set.of(), lockAt);
        List<Match> played = all.stream().filter(match -> match.getAwayTeam() != null).toList();
        // El partido que cierra o, si se cierra después del último con fecha, el último creado.
        Match first = played.stream().filter(match -> match.getMatchDate() != null && !match.getMatchDate().isBefore(lockAt))
                .min(Comparator.comparing(Match::getMatchDate).thenComparing(Match::getId))
                .or(() -> played.stream().max(Comparator.comparing(Match::getId))).orElse(null);
        if (first == null) return List.of();
        boolean groupTournament = edition.isGroupTournamentBracket();
        // Sin cruces publicados aún no hay nada que rellenar.
        if (!groupTournament && closing.groups().isEmpty() && closing.picks().isEmpty()) return List.of();
        String kind = ownTournament(edition) ? MatchReminderSent.MATCH : MatchReminderSent.bracket(edition.getLeague().getId());
        Map<Long, Set<Long>> frozen = matchDateChangeRepository.findByMatchIdIn(all.stream().map(Match::getId).toList())
                .stream().collect(Collectors.groupingBy(MatchDateChange::getUserId,
                        Collectors.mapping(MatchDateChange::getMatchId, Collectors.toSet())));
        Map<Long, PredictionDataDTO> picks = picks(edition);
        // Solo cuenta lo avisado de este cierre: si después se aplazó, el nuevo se recuerda también.
        Set<MatchReminderSent.Key> alreadySent = reminderRepository.findByIdMatchId(first.getId()).stream()
                .filter(sent -> !sent.getSentAt().isBefore(lockAt.minus(LEAD)))
                .map(MatchReminderSent::getId).collect(Collectors.toSet());
        return members.stream()
                .filter(user -> !alreadySent.contains(new MatchReminderSent.Key(user.getId(), first.getId(), kind)))
                .filter(user -> groupTournament ? unfinished(picks.get(user.getId()))
                        : missing(picks.get(user.getId()), lockService.stateAt(edition, all,
                                frozen.getOrDefault(user.getId(), Set.of()), now), closing))
                .map(user -> new Pending(user.getId(), edition.getLeague(), null, first, lockAt, false, kind,
                        user.getZone())).toList();
    }

    /** Porra de un torneo con grupos sin enviar o con cruces sin ganador: lo mismo que la web pide completar. */
    static boolean unfinished(PredictionDataDTO data) {
        if (data == null || data.getChampion() == null || data.getFinalMatch() == null) return true;
        if (data.getThirdPlaceMatch() != null && !data.getThirdPlaceMatch().isEmpty() && data.getThirdPlaceWinner() == null) {
            return true;
        }
        // La primera ronda ya viene dada; cada hueco de las siguientes es un cruce sin ganador.
        return Stream.concat(Stream.of(data.getR32(), data.getR16(), data.getQf(), data.getSf())
                        .filter(round -> round != null && !round.isEmpty()).skip(1).flatMap(List::stream),
                Stream.of(data.getFinalMatch())).flatMap(List::stream).anyMatch(Objects::isNull);
    }

    /** A esa porra le falta algo que se cierra al pasar de {@code open} a {@code closing} y aún se puede enviar. */
    static boolean missing(PredictionDataDTO data, CustomLockService.LockState open, CustomLockService.LockState closing) {
        if (open.fullyLocked()) return false;
        // Sin porra solo se entra antes del primer cierre.
        if (data == null) return !open.anyLocked();
        if (closing.groups().stream().anyMatch(group -> !open.groupLocked(group)
                && (data.getGroups() == null || !data.getGroups().containsKey(group)))) return true;
        // El cuadro se guarda entero: desde que se cierra el primer cruce no se puede completar, falte el que falte.
        if (someTieLocked(open) || !someTieLocked(closing)) return false;
        for (int round = 0; round < closing.picks().size(); round++) {
            for (int index = 0; index < closing.picks().get(round).size(); index++) {
                if (!picked(data, round, index)) return true;
            }
        }
        return false;
    }

    private static boolean someTieLocked(CustomLockService.LockState state) {
        return state.picks().stream().flatMap(List::stream).anyMatch(Boolean::booleanValue);
    }

    /** Miembros de la liga que quieren recordatorios de predicción. */
    List<UserAccount> remindedMembers(League league) {
        return membershipRepository.findByLeagueId(league.getId()).stream()
                .map(Membership::getUser)
                .filter(user -> user != null && user.isMatchRemindersEnabled())
                .toList();
    }

    /** Predicción de cada usuario en la edición. */
    Map<Long, PredictionDataDTO> picks(Edition edition) {
        Map<Long, PredictionDataDTO> picks = new HashMap<>();
        for (Prediction prediction : predictionRepository.findByEditionLeagueId(edition.getLeague().getId())) {
            if (prediction.getUser() != null && Objects.equals(prediction.getEdition().getId(), edition.getId())) {
                picks.put(prediction.getUser().getId(), prediction.getBracketData());
            }
        }
        return picks;
    }

    /** Eliminatoria que cierra antes del horizonte, con su posición en el pronóstico. */
    record Due(int round, int index, DrawnKnockout.Tie tie, Instant lockAt) {}

    /**
     * Eliminatorias con sus dos equipos, sin decidir, que cierran antes de {@code horizon} y aún no han
     * cerrado: cada una al empezar su primer partido o, con cierre por rondas, todas al empezar la primera de
     * su ronda.
     */
    static List<Due> dueTies(Edition edition, List<DrawnKnockout.Round> rounds, Instant now, Instant horizon) {
        Duration offset = Duration.ofMinutes(Math.max(0, edition.getLockOffsetMinutes()));
        boolean perRound = edition.getLockMode() == PredictionLockMode.PER_ROUND;
        List<Due> due = new ArrayList<>();
        for (int round = 0; round < rounds.size(); round++) {
            DrawnKnockout.Round item = rounds.get(round);
            if (!item.drawn()) continue;
            Instant roundStart = roundStart(item);
            List<Match> firstLegs = item.ties().stream().map(tie -> tie.legs().get(0)).toList();
            List<Instant> locks = LockHistory.roundLocks(firstLegs, edition, perRound);
            for (int index = 0; index < item.ties().size(); index++) {
                DrawnKnockout.Tie tie = item.ties().get(index);
                Instant start = perRound ? roundStart : tie.start();
                if (!tie.drawn() || tie.winner() != null || start == null) continue;
                Instant lockAt = start.minus(offset);
                // Cerrado con su hora anterior: un retraso no lo abre, no hay nada que recordar.
                if (locks.get(index) != null && !locks.get(index).isAfter(now)) continue;
                if (lockAt.isAfter(now) && !lockAt.isAfter(horizon)) due.add(new Due(round, index, tie, lockAt));
            }
        }
        return due;
    }

    /** Primer partido de la ronda, o null si ninguno tiene fecha. */
    static Instant roundStart(DrawnKnockout.Round round) {
        return round.ties().stream().map(DrawnKnockout.Tie::start).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
    }

    /** El usuario ya ha elegido quién pasa esa eliminatoria. */
    static boolean picked(PredictionDataDTO data, int round, int index) {
        if (data == null || data.getCustomRounds() == null || round >= data.getCustomRounds().size()) return false;
        List<String> row = data.getCustomRounds().get(round);
        return row != null && index < row.size() && row.get(index) != null;
    }

    /** Aviso con título, texto y la predicción a la que lleva al pulsarlo. */
    PushMessage message(List<Pending> pending, Instant firstLock) {
        Map<Long, League> leagues = new LinkedHashMap<>();
        for (Pending p : pending) leagues.putIfAbsent(p.league().getId(), p.league());
        String hour = AppTime.hour(firstLock, pending.get(0).zone());
        League first = pending.stream().min(Comparator.comparing(Pending::lockAt)).orElseThrow().league();
        String title;
        String body;
        if (pending.size() == 1) {
            DrawnKnockout.Tie tie = pending.get(0).tie();
            title = tie == null ? "Te falta rellenar tu porra"
                    : "Te falta predecir " + teamName(tie.home()) + " – " + teamName(tie.away());
            body = first.getName() + " · cierra a las " + hour;
        } else {
            String what = pending.stream().allMatch(Pending::series) ? " series por predecir"
                    : pending.stream().allMatch(item -> item.tie() != null) ? " eliminatorias por predecir" : " predicciones";
            title = "Te faltan " + pending.size() + what;
            String where = leagues.size() == 1 ? first.getName() : "En " + leagues.size() + " ligas";
            body = where + " · la primera cierra a las " + hour;
        }
        return new PushMessage(title, body, "/prediction?group=" + first.getId(), "prediction-reminder");
    }

    private static String teamName(Team team) {
        return team == null || team.getName() == null ? "Por definir" : team.getName();
    }
}
