package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.PokerSession;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

final class PokerTournament {
    static final int MAX_ENTRIES = app.porrapp.dto.PokerDTO.MAX_ENTRIES;

    private PokerTournament() {
    }

    static void validate(Settings settings) {
        validateShares(settings.prizeShares());
        var levels = settings.levels();
        if (levels.getFirst().big() == 0 || levels.getLast().big() == 0
                || levels.stream().anyMatch(level -> level.big() == 0
                    ? level.small() != 0 || level.ante() != 0
                    : level.small() == 0 || level.small() >= level.big())) {
            throw BusinessException.badRequest("Revisa las ciegas. Un descanso debe tener ciegas y ante a cero");
        }
        if (settings.rebuy() != null && settings.rebuy().throughLevel() > levels.size()
                || settings.addOn() != null && settings.addOn().throughLevel() > levels.size()) {
            throw BusinessException.badRequest("Revisa hasta qué nivel se permiten las recompras y el extra de fichas");
        }
    }

    /**
     * Cambia los ajustes con la mesa ya en juego. Lo apuntado tiene que seguir cabiendo: el nivel en curso,
     * las recompras y extras hechos (salvo los que ya pasaban del límite por una corrección a mano) y las
     * cantidades fijas del reparto. Si cambia la duración del nivel en curso, se conserva lo ya jugado de él.
     */
    static void editLive(PokerSession session, Settings requested, long now) {
        validate(requested);
        // Quien vuelve al reparto según entradas deja atrás las cantidades que fijó antes.
        Settings settings = requested.byEntries() ? requested.withoutAmounts() : requested;
        BlindClock clock = clockAt(session.getBlindClock(), session.getSettings().levels(), now);
        var levels = settings.levels();
        if (clock != null && clock.level() >= levels.size()) {
            throw BusinessException.badRequest("El torneo va por el nivel " + (clock.level() + 1)
                    + ". Deja al menos " + (clock.level() + 1) + " niveles");
        }
        Settings before = session.getSettings();
        if (session.getEntries().stream().anyMatch(entry -> !fits(before.rebuy(), settings.rebuy(), entry.rebuys())
                || !fits(before.addOn(), settings.addOn(), entry.addOns()))) {
            throw BusinessException.badRequest("Hay recompras o extras de fichas apuntados que ya no caben. Quítalos antes");
        }
        // Si ya sobraban premios (se quitó a alguien), el resto de los ajustes se puede guardar igual.
        if (!settings.byEntries() && settings.prizePlaces() > session.getEntries().size()
                && (before.byEntries() || settings.prizePlaces() > before.prizePlaces())) {
            throw BusinessException.badRequest(MORE_PRIZES_THAN_PLAYERS);
        }
        session.setSettings(settings);
        checkAmountsFit(settings.prizeAmounts(), pot(session));
        if (clock != null && clock.remainingMs() > 0) {
            long played = duration(before.levels().get(clock.level())) - clock.remainingMs();
            long remaining = Math.max(1000L, duration(levels.get(clock.level())) - Math.max(0L, played));
            session.setBlindClock(new BlindClock(clock.level(), clock.endsAt() == null ? null : now + remaining,
                    remaining, clock.won()));
        } else {
            session.setBlindClock(clock);
        }
    }

    /** Deja a esos jugadores en la mesa; si con ellos vuelve a haber rival, el reloj sigue. */
    static void seat(PokerSession session, List<Entry> entries, long now) {
        int before = remaining(session);
        session.setEntries(entries);
        followTable(session, before, now);
    }

    static boolean won(PokerSession session) {
        return !session.getEliminations().isEmpty() && remaining(session) <= 1;
    }

    /** Saca de la mesa en juego a quien se apuntó por error, con lo que hubiera pagado. */
    static void removeEntry(PokerSession session, long playerId) {
        var entries = new ArrayList<>(session.getEntries());
        if (!entries.removeIf(entry -> entry.playerId() == playerId)) return;
        if (session.getEliminations().containsAll(entries.stream().map(Entry::playerId).toList())) {
            throw BusinessException.conflict("La mesa no puede quedarse sin jugadores");
        }
        int before = remaining(session);
        session.setEntries(entries);
        session.setEliminations(session.getEliminations().stream().filter(id -> id != playerId).toList());
        forgetComebacks(session, playerId);
        followTable(session, before, System.currentTimeMillis());
        fitPrizes(session);
    }

    private static void validateShares(List<Integer> shares) {
        if (shares == null || shares.isEmpty() || shares.stream().mapToInt(Integer::intValue).sum() != 100) {
            throw BusinessException.badRequest("El reparto de premios debe sumar el 100 %");
        }
    }

    static void apply(PokerSession session, Command command, long now) {
        if (command.action() == Action.START) {
            start(session, now);
            return;
        }
        if (session.getStartedAt() == null) {
            throw BusinessException.conflict("El torneo todavía no ha empezado");
        }
        BlindClock clock = clockAt(session.getBlindClock(), session.getSettings().levels(), now);
        int before = remaining(session);
        switch (command.action()) {
            case PAUSE -> {
                if (clock.endsAt() != null) {
                    session.setBlindClock(new BlindClock(clock.level(), null, clock.remainingMs()));
                }
            }
            case RESUME -> {
                if (clock.endsAt() == null && clock.remainingMs() > 0) {
                    session.setBlindClock(new BlindClock(clock.level(), now + clock.remainingMs(), clock.remainingMs()));
                }
            }
            case NEXT_LEVEL -> {
                int next = clock.level() + 1;
                if (next >= session.getSettings().levels().size()) {
                    throw BusinessException.conflict("Ya estáis en el último nivel");
                }
                long duration = duration(session.getSettings().levels().get(next));
                Long endsAt = clock.endsAt() == null ? null : now + duration;
                session.setBlindClock(new BlindClock(next, endsAt, duration));
            }
            case REBUY, ADD_ON -> extra(session, command, clock);
            case UNDO_REBUY, UNDO_ADD_ON -> undoExtra(session, command);
            case ELIMINATE -> eliminate(session, command.playerId());
            case UNDO_ELIMINATION -> {
                if (command.playerId() != null) {
                    revive(session, command.playerId());
                } else if (!session.getEliminations().isEmpty()) {
                    session.setEliminations(new ArrayList<>(
                            session.getEliminations().subList(0, session.getEliminations().size() - 1)));
                }
            }
            case SET_PRIZES -> setPrizes(session, command);
            case SET_EXTRAS -> setExtras(session, command);
            case SET_CLOCK -> setClock(session, command, clock, now);
            case SET_ELIMINATIONS -> setEliminations(session, command.order());
            case CLOSE -> {
                // El reparto que ya había no se vuelve a comprobar: si quitaron a alguien y hay más premios que
                // jugadores, los que no tienen dueño quedan como sobrante.
                if ((command.prizeShares() != null || command.prizeAmounts() != null) && !samePrizes(session, command)) {
                    setPrizes(session, command);
                }
                if (command.payouts() == null) checkAmountsFit(session.getSettings().prizeAmounts(), pot(session));
                if (command.finalStacks() != null) {
                    finishStacks(session, command.finalStacks());
                } else if (remaining(session) != 1 && command.payouts() == null) {
                    // Sin fichas solo se cierra con varios en la mesa si pactan el reparto sin contarlas.
                    throw BusinessException.conflict("Para cerrar, tiene que quedar un solo jugador");
                } else {
                    // Las contadas antes de reabrir no valen si esta vez se cierra sin contar.
                    session.setEntries(session.getEntries().stream().map(entry -> entry.withFinalChips(null)).toList());
                }
                if (command.payouts() != null) setPayouts(session, command.payouts());
                session.setBlindClock(new BlindClock(clock.level(), null, clock.remainingMs()));
                session.setClosedAt(now);
            }
            default -> throw new IllegalArgumentException("Acción inesperada: " + command.action());
        }
        if (session.getClosedAt() == null) followTable(session, before, now);
    }

    /** Con uno solo en la mesa el reloj se para; si vuelve a haber rival, sigue donde estaba. */
    private static void followTable(PokerSession session, int before, long now) {
        BlindClock clock = clockAt(session.getBlindClock(), session.getSettings().levels(), now);
        if (clock == null) return;
        int left = remaining(session);
        if (before > 1 && left <= 1 && clock.endsAt() != null) {
            session.setBlindClock(new BlindClock(clock.level(), null, clock.remainingMs(), true));
        } else if (before <= 1 && left > 1 && Boolean.TRUE.equals(clock.won()) && clock.remainingMs() > 0) {
            session.setBlindClock(new BlindClock(clock.level(), now + clock.remainingMs(), clock.remainingMs()));
        }
    }

    /**
     * Edición del organizador: fija recompras y add-ons sin mirar el corte ni el límite (tope técnico 99). Los que el
     * torneo no tiene no se pueden sumar: no pagarían nada y darían puntos.
     */
    private static void setExtras(PokerSession session, Command command) {
        if (command.rebuys() == null || command.addOns() == null) {
            throw BusinessException.badRequest("Indica las recompras y los add-ons");
        }
        Entry player = session.getEntries().stream()
                .filter(entry -> command.playerId() != null && entry.playerId() == command.playerId()).findFirst()
                .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        Settings settings = session.getSettings();
        if (settings.rebuy() == null && command.rebuys() > player.rebuys()) {
            throw BusinessException.conflict("Este torneo no tiene recompras");
        }
        if (settings.addOn() == null && command.addOns() > player.addOns()) {
            throw BusinessException.conflict("Este torneo no tiene add-ons");
        }
        replaceEntry(session, player.withExtras(command.rebuys(), command.addOns()));
        forgetComebacks(session, player.playerId());
        fitPrizes(session);
    }

    /**
     * Edición del organizador: fija quién ha caído y en qué orden (el primero de la lista es el primero en
     * caer). Sirve para corregir el orden o a quién se marcó; siempre queda alguien en la mesa.
     */
    private static void setEliminations(PokerSession session, List<Long> order) {
        if (order == null) throw BusinessException.badRequest("Indica el orden de los eliminados");
        var players = session.getEntries().stream().map(Entry::playerId).toList();
        if (order.stream().distinct().count() != order.size() || !players.containsAll(order)
                || order.size() >= players.size()) {
            throw BusinessException.badRequest("Los eliminados tienen que ser jugadores de la mesa y dejar a uno en juego");
        }
        session.setEliminations(List.copyOf(order));
        session.setComebacks(List.of());
    }

    /**
     * Reabre un torneo cerrado: vuelve a estar en juego con el reloj parado. Lo repartido se descarta, porque se
     * vuelve a calcular al cerrar; los que seguían en la mesa conservan las fichas que contaron.
     */
    static void reopen(PokerSession session) {
        session.setClosedAt(null);
        session.setEntries(session.getEntries().stream()
                .map(entry -> new Entry(entry.playerId(), entry.name(), entry.rebuys(), entry.addOns(),
                        session.getEliminations().contains(entry.playerId()) ? null : entry.finalChips())).toList());
        // Al corregirlo cerrado pudo quedar un bote menor que las cantidades fijas.
        fitPrizes(session);
    }

    /** Si con el bote actual ya no caben las cantidades fijas, el reparto vuelve al de antes de fijarlas. */
    private static void fitPrizes(PokerSession session) {
        Settings settings = session.getSettings();
        List<Long> amounts = settings.prizeAmounts();
        if (amounts != null && amounts.stream().mapToLong(Long::longValue).sum() > pot(session)) {
            session.setSettings(settings.withoutAmounts());
        }
    }

    /**
     * Pone a otro jugador en el sitio de {@code oldId}: hereda recompras, add-ons y su puesto entre los
     * eliminados. El nuevo no puede estar ya en la mesa.
     */
    static void swapPlayer(PokerSession session, long oldId, long newId, String newName) {
        if (oldId == newId) throw BusinessException.badRequest("Elige a otro jugador");
        if (session.getEntries().stream().anyMatch(entry -> entry.playerId() == newId)) {
            throw BusinessException.conflict("Ese jugador ya está en la mesa");
        }
        if (session.getEntries().stream().noneMatch(entry -> entry.playerId() == oldId)) {
            throw BusinessException.notFound("Jugador no encontrado");
        }
        session.setEntries(session.getEntries().stream().map(entry -> entry.playerId() == oldId
                ? new Entry(newId, newName, entry.rebuys(), entry.addOns(), entry.finalChips(), entry.prizeCents(),
                        entry.points(), entry.place())
                : entry).toList());
        session.setEliminations(swapped(session.getEliminations(), oldId, newId));
        session.setComebacks(session.getComebacks().stream().map(back -> new Comeback(
                back.playerId() == oldId ? newId : back.playerId(), back.rebuys(),
                swapped(back.after(), oldId, newId))).toList());
    }

    private static List<Long> swapped(List<Long> ids, long oldId, long newId) {
        return ids.stream().map(id -> id == oldId ? newId : id).toList();
    }

    /** Edición del organizador: va a cualquier nivel (también hacia atrás) con el tiempo que se diga. */
    private static void setClock(PokerSession session, Command command, BlindClock clock, long now) {
        List<BlindLevel> levels = session.getSettings().levels();
        if (command.level() == null || command.remainingMs() == null || command.level() >= levels.size()) {
            throw BusinessException.badRequest("Indica un nivel del torneo y el tiempo que le queda");
        }
        long remaining = Math.min(Math.max(command.remainingMs(), 1000L), duration(levels.get(command.level())));
        boolean paused = clock == null || clock.endsAt() == null;
        session.setBlindClock(new BlindClock(command.level(), paused ? null : now + remaining, remaining,
                clock == null ? null : clock.won()));
    }

    private static final String MORE_PRIZES_THAN_PLAYERS = "Hay más puestos premiados que jugadores. Ajusta el reparto";

    /** El reparto que llega es el que ya tiene el torneo. */
    private static boolean samePrizes(PokerSession session, Command command) {
        Settings settings = session.getSettings();
        if (settings.byEntries() || (command.prizeShares() == null) == (command.prizeAmounts() == null)) return false;
        return command.prizeAmounts() != null ? command.prizeAmounts().equals(settings.prizeAmounts())
                : settings.prizeAmounts() == null && command.prizeShares().equals(settings.prizeShares());
    }

    /** Cambia el reparto en juego: por porcentajes o por cantidades fijas que no superen el bote. */
    private static void setPrizes(PokerSession session, Command command) {
        boolean amounts = command.prizeAmounts() != null;
        if (amounts == (command.prizeShares() != null)) {
            throw BusinessException.badRequest("Indica el reparto en porcentajes o en cantidades, no ambos");
        }
        if (!amounts) validateShares(command.prizeShares());
        int places = amounts ? command.prizeAmounts().size() : command.prizeShares().size();
        if (places > session.getEntries().size()) {
            throw BusinessException.badRequest(MORE_PRIZES_THAN_PLAYERS);
        }
        if (amounts) checkAmountsFit(command.prizeAmounts(), pot(session));
        Settings old = session.getSettings();
        session.setSettings(old.withPrizes(amounts ? old.prizeShares() : List.copyOf(command.prizeShares()),
                amounts ? List.copyOf(command.prizeAmounts()) : null));
    }

    /**
     * Guarda lo que se lleva cada jugador, elegido al cerrar. A propósito no se comprueba que sume el bote:
     * se reparte en números redondos y lo que sobra se muestra aparte. Quien no aparece se lleva cero.
     */
    private static void setPayouts(PokerSession session, List<Payout> payouts) {
        var ids = payouts.stream().map(Payout::playerId).toList();
        var players = session.getEntries().stream().map(Entry::playerId).toList();
        if (ids.stream().distinct().count() != ids.size() || !players.containsAll(ids)) {
            throw BusinessException.badRequest("El reparto incluye jugadores que no están en el torneo");
        }
        session.setEntries(session.getEntries().stream().map(entry -> payouts.stream()
                .filter(payout -> payout.playerId() == entry.playerId()).findFirst()
                .map(payout -> entry.withPayout(payout.prizeCents(), payout.points().setScale(2, RoundingMode.DOWN)))
                .orElseGet(() -> entry.withPayout(0, BigDecimal.ZERO.setScale(2)))).toList());
    }

    /**
     * Corrige un torneo cerrado. Los puestos corregidos se guardan en cada jugador; las fichas finales y quién
     * seguía en la mesa no se tocan, así que al reabrirlo vuelve como estaba. Si se quitan las fichas sin
     * cambiar los puestos, los que seguían en la mesa comparten el primero.
     */
    static void editResults(PokerSession session, EditResults request) {
        List<Entry> entries = session.getEntries();
        List<Long> ids = request.standings().stream().map(ResultEdit::playerId).toList();
        if (ids.size() != entries.size() || ids.stream().distinct().count() != ids.size()
                || !entries.stream().map(Entry::playerId).toList().containsAll(ids)) {
            throw BusinessException.badRequest("La clasificación tiene que incluir a todos los jugadores del torneo");
        }
        Settings settings = session.getSettings();
        if (request.buyInCents() != null || request.rebuyCostCents() != null || request.addOnCostCents() != null) {
            settings = settings.withCosts(request.buyInCents() != null ? request.buyInCents() : settings.buyInCents(),
                    request.rebuyCostCents(), request.addOnCostCents());
            session.setSettings(settings);
        }
        for (ResultEdit edit : request.standings()) {
            Entry noted = entries.stream().filter(entry -> entry.playerId() == edit.playerId()).findFirst().orElseThrow();
            // El límite frena los aumentos: lo que ya se apuntó a mano por encima se puede dejar como está.
            if (edit.rebuys() > noted.rebuys() && !allowed(settings.rebuy(), edit.rebuys())
                    || edit.addOns() > noted.addOns() && !allowed(settings.addOn(), edit.addOns())) {
                throw BusinessException.badRequest("Hay más recompras o add-ons de los que permite el torneo");
            }
        }
        List<Result> before = view(session, 0).results();
        List<Integer> places = places(request.standings(), before);
        boolean keepChips = !Boolean.TRUE.equals(request.clearChips());
        // Al quitar las fichas sin puestos corregidos, el puesto vuelve a salir de quién seguía en la mesa.
        boolean moved = !samePlaces(before, ids, places);
        session.setEntries(request.standings().stream().map(edit -> {
            Entry entry = entries.stream().filter(candidate -> candidate.playerId() == edit.playerId())
                    .findFirst().orElseThrow();
            Entry edited = entry.withExtras(edit.rebuys(), edit.addOns())
                    .withFinalChips(keepChips ? entry.finalChips() : null);
            // Quien corrige a mano el premio o los puntos manda sobre el reparto calculado.
            return edit.prizeCents() == null || edit.points() == null ? edited
                    : edited.withPayout(edit.prizeCents(), edit.points().setScale(2, RoundingMode.DOWN));
        }).toList());
        boolean corrected = entries.stream().anyMatch(entry -> entry.place() != null);
        if (moved || !keepChips) placeBy(session, ids, moved || corrected ? places : null);
        session.setScheduledOn(request.date());
        boolean manual = request.standings().stream().allMatch(edit -> edit.prizeCents() != null && edit.points() != null);
        if (!manual) checkAmountsFit(session.getSettings().prizeAmounts(), pot(session));
    }

    /**
     * Puesto de cada fila enviada: el que trae o, si no trae ninguno, el de la lista conservando los empates que
     * sigan juntos. Los empatados comparten puesto y el siguiente salta los que ocupan (1, 1, 3…).
     */
    private static List<Integer> places(List<ResultEdit> standings, List<Result> before) {
        boolean explicit = standings.stream().allMatch(edit -> edit.place() != null);
        var old = before.stream().collect(java.util.stream.Collectors.toMap(Result::playerId, Result::place));
        var places = new ArrayList<Integer>();
        for (int i = 0; i < standings.size(); i++) {
            ResultEdit edit = standings.get(i);
            boolean tied = i > 0 && (explicit ? edit.place().equals(standings.get(i - 1).place())
                    : old.get(edit.playerId()).equals(old.get(standings.get(i - 1).playerId())));
            int place = tied ? places.getLast() : i + 1;
            if (explicit && edit.place() != place) {
                throw BusinessException.badRequest("Los puestos de la clasificación no cuadran. Revísalos");
            }
            places.add(place);
        }
        return places;
    }

    private static boolean samePlaces(List<Result> results, List<Long> ids, List<Integer> places) {
        return results.stream().allMatch(result -> places.get(ids.indexOf(result.playerId())) == result.place());
    }

    /**
     * Fija los puestos corregidos (null, los de la mesa) y pone a los eliminados en ese mismo orden de caída. Quien
     * pactó sigue contando como vivo; con un solo ganador, el que quede primero es el que seguía en la mesa.
     */
    private static void placeBy(PokerSession session, List<Long> ids, List<Integer> places) {
        session.setEntries(session.getEntries().stream()
                .map(entry -> entry.withPlace(places == null ? null : places.get(ids.indexOf(entry.playerId())))).toList());
        List<Long> out = remaining(session) == 1 ? ids.subList(1, ids.size()) : session.getEliminations();
        session.setEliminations(out.stream()
                .sorted(Comparator.comparingInt((Long id) -> ids.indexOf(id)).reversed()).toList());
    }

    private static boolean allowed(Extra extra, int count) {
        return count == 0 || extra != null && (extra.limit() == null || count <= extra.limit());
    }

    /** Lo apuntado cabe en los ajustes nuevos, o ya pasaba de los de antes y el extra sigue existiendo. */
    private static boolean fits(Extra before, Extra after, int count) {
        return allowed(after, count) || !allowed(before, count) && (after != null || before == null);
    }

    private static void checkAmountsFit(List<Long> amounts, long pot) {
        if (amounts != null && amounts.stream().mapToLong(Long::longValue).sum() > pot) {
            throw BusinessException.badRequest("Las cantidades del reparto superan el bote. Ajusta el reparto");
        }
    }

    private static long pot(PokerSession session) {
        return session.getEntries().stream().mapToLong(entry -> paid(entry, session.getSettings())).sum();
    }

    private static void finishStacks(PokerSession session, List<FinalStack> stacks) {
        var active = session.getEntries().stream()
                .filter(entry -> !session.getEliminations().contains(entry.playerId())).toList();
        var ids = stacks.stream().map(FinalStack::playerId).collect(java.util.stream.Collectors.toSet());
        if (stacks.size() != active.size() || ids.size() != stacks.size()
                || !ids.equals(active.stream().map(Entry::playerId).collect(java.util.stream.Collectors.toSet()))
                || stacks.stream().anyMatch(stack -> stack.chips() < 0)) {
            throw BusinessException.badRequest("Indica las fichas de todos los jugadores que siguen en la mesa");
        }
        Settings settings = session.getSettings();
        long total = session.getEntries().stream().mapToLong(entry -> settings.startingChips()
                + (settings.rebuy() == null ? 0L : (long) settings.rebuy().chips() * entry.rebuys())
                + (settings.addOn() == null ? 0L : (long) settings.addOn().chips() * entry.addOns())).sum();
        if (stacks.stream().mapToLong(FinalStack::chips).sum() != total) {
            throw BusinessException.badRequest("La suma debe coincidir con las fichas en juego: " + total);
        }
        session.setEntries(session.getEntries().stream().map(entry -> entry.withFinalChips(stacks.stream()
                .filter(stack -> stack.playerId() == entry.playerId())
                .map(FinalStack::chips).findFirst().orElse(0L))).toList());
    }

    private static void start(PokerSession session, long now) {
        if (session.getStartedAt() != null) throw BusinessException.conflict("El torneo ya ha empezado");
        int count = session.getEntries().size();
        if (count < 2) throw BusinessException.badRequest("Confirma al menos dos jugadores");
        if (!session.getSettings().byEntries() && count < session.getSettings().prizePlaces()) {
            throw BusinessException.badRequest(MORE_PRIZES_THAN_PLAYERS);
        }
        long duration = duration(session.getSettings().levels().getFirst());
        // Empieza parado: la mesa se sienta con calma y el reloj arranca cuando alguien le da.
        session.setBlindClock(new BlindClock(0, null, duration));
        session.setStartedAt(now);
    }

    private static void eliminate(PokerSession session, Long playerId) {
        activeEntry(session, playerId);
        var order = new ArrayList<>(session.getEliminations());
        order.add(playerId);
        session.setEliminations(order);
    }

    /** Quita la eliminación de un jugador concreto; los demás conservan su orden. */
    private static void revive(PokerSession session, Long playerId) {
        if (!session.getEliminations().contains(playerId)) {
            throw BusinessException.conflict("Ese jugador no está eliminado");
        }
        session.setEliminations(session.getEliminations().stream()
                .filter(id -> !id.equals(playerId)).toList());
    }

    private static void extra(PokerSession session, Command command, BlindClock clock) {
        boolean rebuy = command.action() == Action.REBUY;
        boolean comeback = rebuy && command.playerId() != null
                && session.getEliminations().contains(command.playerId());
        Entry player = comeback
                ? session.getEntries().stream().filter(entry -> entry.playerId() == command.playerId())
                        .findFirst().orElseThrow()
                : activeEntry(session, command.playerId());
        Extra option = rebuy ? session.getSettings().rebuy() : session.getSettings().addOn();
        int count = rebuy ? player.rebuys() : player.addOns();
        if (option == null || (option.limit() != null && count >= option.limit()) || clock.level() >= buyUntil(session.getSettings().levels(), option.throughLevel())
                || clock.remainingMs() == 0) {
            throw BusinessException.conflict("Ese extra de fichas ya no está disponible para este jugador");
        }
        if (comeback) {
            List<Long> out = session.getEliminations();
            var comebacks = new ArrayList<>(session.getComebacks());
            comebacks.add(new Comeback(player.playerId(), player.rebuys() + 1,
                    List.copyOf(out.subList(0, out.indexOf(player.playerId())))));
            session.setComebacks(comebacks);
            revive(session, player.playerId());
        }
        replaceEntry(session, rebuy ? player.rebuy() : player.addOn());
    }

    private static void undoExtra(PokerSession session, Command command) {
        Entry player = session.getEntries().stream()
                .filter(entry -> command.playerId() != null && entry.playerId() == command.playerId()).findFirst()
                .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        boolean rebuy = command.action() == Action.UNDO_REBUY;
        if ((rebuy ? player.rebuys() : player.addOns()) == 0) {
            throw BusinessException.conflict("Este jugador no tiene ningún extra de ese tipo");
        }
        if (rebuy) undoComeback(session, player);
        replaceEntry(session, player.undoExtra(rebuy));
        fitPrizes(session);
    }

    /** Si la recompra que se deshace es la que devolvió al jugador a la mesa, vuelve a su puesto entre los eliminados. */
    private static void undoComeback(PokerSession session, Entry player) {
        Comeback back = session.getComebacks().stream().filter(one -> one.playerId() == player.playerId()
                && one.rebuys() == player.rebuys()).findFirst().orElse(null);
        if (back == null) return;
        var out = new ArrayList<>(session.getEliminations());
        if (!out.contains(player.playerId())) {
            if (remaining(session) <= 1) {
                throw BusinessException.conflict("Es el único que queda en la mesa: deshaz antes la última eliminación");
            }
            int place = 0;
            for (int i = 0; i < out.size(); i++) if (back.after().contains(out.get(i))) place = i + 1;
            out.add(place, player.playerId());
            session.setEliminations(out);
        }
        session.setComebacks(session.getComebacks().stream().filter(one -> one != back).toList());
    }

    private static void forgetComebacks(PokerSession session, long playerId) {
        session.setComebacks(session.getComebacks().stream().filter(back -> back.playerId() != playerId).toList());
    }

    private static void replaceEntry(PokerSession session, Entry player) {
        session.setEntries(session.getEntries().stream()
                .map(entry -> entry.playerId() == player.playerId() ? player : entry).toList());
    }

    private static Entry activeEntry(PokerSession session, Long playerId) {
        if (playerId == null || remaining(session) <= 1 || session.getEliminations().contains(playerId)) {
            throw BusinessException.conflict("El jugador no está en juego");
        }
        return session.getEntries().stream().filter(entry -> entry.playerId() == playerId).findFirst()
                .orElseThrow(() -> BusinessException.conflict("El jugador no está en juego"));
    }

    private static int remaining(PokerSession session) {
        return session.getEntries().size() - session.getEliminations().size();
    }

    private static long duration(BlindLevel level) {
        return level.minutes() * 60_000L;
    }

    /** Nivel en que se cierra un extra: su corte más los descansos que lo siguen, para comprar en la pausa. */
    static int buyUntil(List<BlindLevel> levels, int throughLevel) {
        int end = throughLevel;
        while (end < levels.size() && levels.get(end).big() == 0) end++;
        return end;
    }

    static BlindClock clockAt(BlindClock clock, List<BlindLevel> levels, long now) {
        if (clock == null || clock.endsAt() == null) return clock;
        int level = clock.level();
        long deadline = clock.endsAt();
        while (deadline <= now && level + 1 < levels.size()) {
            deadline += duration(levels.get(++level));
        }
        return deadline <= now
                ? new BlindClock(level, null, 0)
                : new BlindClock(level, deadline, deadline - now);
    }

    private static long paid(Entry entry, Settings settings) {
        return settings.buyInCents()
                + (settings.rebuy() == null ? 0L : (long) settings.rebuy().costCents() * entry.rebuys())
                + (settings.addOn() == null ? 0L : (long) settings.addOn().costCents() * entry.addOns());
    }

    static List<Long> prizes(long pot, List<Integer> shares) {
        var prizes = new ArrayList<>(shares.stream().map(share -> pot * share / 100).toList());
        long remainder = pot - prizes.stream().mapToLong(Long::longValue).sum();
        prizes.set(0, prizes.getFirst() + remainder);
        return List.copyOf(prizes);
    }

    /** Desde cuándo lo que sobra de las cantidades fijas queda aparte: los torneos cerrados antes no cambian. */
    static final long LEFTOVER_APART_SINCE = java.time.Instant.parse("2026-12-25T00:00:00Z").toEpochMilli();

    /**
     * Premios por puesto. Con cantidades fijas, lo que sobra del bote queda aparte, por si la mesa lo dona.
     * Antes se sumaba al primero, salvo en los torneos según entradas con el dinero cambiado a mano.
     */
    private static List<Long> prizes(long pot, Settings settings, Long closedAt) {
        if (settings.prizeAmounts() == null) return prizes(pot, settings.prizeShares());
        if (closedAt == null || closedAt >= LEFTOVER_APART_SINCE || settings.pointsFollowEntries()) {
            return List.copyOf(settings.prizeAmounts());
        }
        var prizes = new ArrayList<>(settings.prizeAmounts());
        long remainder = pot - prizes.stream().mapToLong(Long::longValue).sum();
        if (remainder > 0) prizes.set(0, prizes.getFirst() + remainder);
        return List.copyOf(prizes);
    }

    /**
     * Puntos de la liga por puesto, en centésimas: siempre se reparten 9. Con tres premios o más, 5-3-1;
     * con dos, 5-4; con uno, los 9 para el ganador.
     */
    static List<Long> pointsScale(int prizePlaces) {
        return switch (prizePlaces) {
            case 1 -> List.of(900L);
            case 2 -> List.of(500L, 400L);
            default -> List.of(500L, 300L, 100L);
        };
    }

    /** Cuánto más se lleva cada puesto que el siguiente en el reparto según entradas: un 45 %. */
    static final double PRIZE_STEP_UP = 1.45;

    /** Entradas del torneo: la inscripción de cada jugador más sus recompras y add-ons. */
    static int entryCount(List<Entry> entries) {
        return entries.stream().mapToInt(entry -> 1 + entry.rebuys() + entry.addOns()).sum();
    }

    /**
     * Puestos que cobran: por jugadores, 2 por debajo de 9, 3 desde 9, 4 desde 18 y uno más cada 9. Luego,
     * según el bote: uno más si aun así el último se llevaría 3 entradas o más (sin pasar de un tercio de la
     * mesa) y uno menos mientras el último no llegue a 1,5 entradas. Nunca cobran todos los jugadores.
     */
    static int placesByEntries(int players, long pot, long buyInCents) {
        int most = Math.max(1, Math.min(20, players - 1));
        int places = Math.min(most, players / 9 + 2);
        if (buyInCents <= 0) return places;
        int cap = Math.min(most, Math.max(places, (players + 2) / 3));
        if (places < cap && last(pot, places + 1) >= 3.0 * buyInCents) places++;
        while (places > 1 && last(pot, places) < 1.5 * buyInCents) places--;
        return places;
    }

    private static double last(long pot, int places) {
        return pot * sharesByEntries(places)[places - 1];
    }

    /** Parte del bote de cada puesto: cada uno se lleva un 45 % más que el siguiente. */
    static double[] sharesByEntries(int places) {
        double[] shares = new double[places];
        double total = 0;
        for (int i = 0; i < places; i++) total += shares[i] = Math.pow(PRIZE_STEP_UP, places - 1 - i);
        for (int i = 0; i < places; i++) shares[i] /= total;
        return shares;
    }

    /**
     * Premios según entradas, cada uno al billete más cercano del paso del torneo (justo en la mitad, hacia
     * abajo) y sin que un puesto cobre más que el de arriba. Si así se pasa del bote, baja el que menos subió
     * al redondear. Lo que no se reparte no va al primero: queda como sobrante, por si la mesa lo dona.
     */
    static List<Long> prizesByEntries(long pot, int places, long step) {
        double[] exact = sharesByEntries(places);
        long[] prizes = new long[places];
        for (int i = 0; i < places; i++) {
            exact[i] *= pot;
            prizes[i] = (long) Math.ceil(exact[i] / step - 0.5 - 1e-9) * step;
            if (i > 0) prizes[i] = Math.min(prizes[i], prizes[i - 1]);
        }
        while (java.util.Arrays.stream(prizes).sum() > pot) {
            int lower = -1;
            for (int i = 0; i < places; i++) {
                if (prizes[i] > exact[i] && (lower < 0 || prizes[i] - exact[i] < prizes[lower] - exact[lower])) lower = i;
            }
            if (lower < 0) lower = places - 1;
            prizes[lower] -= step;
            for (int i = lower + 1; i < places; i++) prizes[i] = Math.min(prizes[i], prizes[i - 1]);
        }
        var result = new ArrayList<Long>(places);
        for (long prize : prizes) result.add(Math.max(0, prize));
        return List.copyOf(result);
    }

    /**
     * Puntos por puesto según entradas, en centésimas: uno por entrada, repartidos entre los que cobran con
     * los mismos porcentajes que el dinero y en puntos enteros (los que faltan, a los que más perdieron al
     * redondear). El ganador siempre se lleva más que el segundo: con cuatro entradas y dos premios, 3 y 1 en
     * vez de 2 y 2. El punto de cada jugador por presentarse va aparte.
     */
    static List<Long> pointsByEntries(int entries, int places) {
        return pointsByEntries(entries, places, true);
    }

    private static List<Long> pointsByEntries(int entries, int places, boolean winnerAhead) {
        double[] shares = sharesByEntries(places);
        long[] points = new long[places];
        long given = 0;
        for (int i = 0; i < places; i++) given += points[i] = (long) Math.floor(entries * shares[i] + 1e-9);
        var order = new ArrayList<Integer>();
        for (int i = 0; i < places; i++) order.add(i);
        order.sort(Comparator.comparingDouble((Integer i) -> -(entries * shares[i] - points[i]))
                .thenComparingInt(i -> i));
        for (int i = 0; given < entries; i++, given++) points[order.get(i % places)]++;
        if (winnerAhead && places > 1 && points[0] == points[1] && points[1] > 0) {
            points[0]++;
            points[1]--;
        }
        var result = new ArrayList<Long>(places);
        for (long value : points) result.add(value * 100);
        return List.copyOf(result);
    }

    /** Puntos por estar en un torneo según entradas, en centésimas. */
    static final long POINTS_FOR_PLAYING = 100;

    /** Premios por puesto del torneo, sea cual sea el modo del reparto. */
    static List<Long> prizes(long pot, Settings settings, List<Entry> entries, Long closedAt) {
        if (!settings.byEntries()) return prizes(pot, settings, closedAt);
        long step = settings.roundingCents() == null ? 100 : settings.roundingCents();
        return prizesByEntries(pot, placesByEntries(entries.size(), pot, settings.buyInCents()), step);
    }

    /**
     * Desde cuándo el ganador se lleva siempre más puntos que el segundo: los torneos cerrados antes conservan
     * los que ya enseñaban aunque no los tuvieran guardados.
     */
    static final long WINNER_AHEAD_SINCE = java.time.Instant.parse("2026-12-25T00:00:00Z").toEpochMilli();

    /** Puntos por puesto del torneo, en centésimas, sea cual sea el modo del reparto. */
    static List<Long> points(Settings settings, List<Entry> entries, Long closedAt) {
        if (!settings.pointsFollowEntries()) return points(settings);
        long pot = entries.stream().mapToLong(entry -> paid(entry, settings)).sum();
        return pointsByEntries(entryCount(entries),
                placesByEntries(entries.size(), pot, settings.buyInCents()),
                closedAt == null || closedAt >= WINNER_AHEAD_SINCE);
    }

    /**
     * Rehace los puntos de un torneo cerrado con el reparto según entradas, por el puesto en que acabó cada
     * uno (los empatados se reparten lo de sus puestos). El dinero se queda como estaba: ya se repartió y
     * queda fijado en cada jugador. El torneo pasa a ir según entradas, así no se vuelve a rehacer.
     */
    static void recalculatePoints(PokerSession session, long now) {
        var results = view(session, now).results();
        List<Long> byPlace = points(session.getSettings().withPrizesByEntries(), session.getEntries(),
                session.getClosedAt());
        session.setEntries(session.getEntries().stream().map(entry -> {
            Result result = results.stream().filter(row -> row.playerId() == entry.playerId()).findFirst()
                    .orElseThrow();
            var tied = results.stream().filter(row -> row.place() == result.place())
                    .map(Result::playerId).sorted().toList();
            long points = POINTS_FOR_PLAYING
                    + share(byPlace, result.place(), tied.size(), tied.indexOf(entry.playerId()));
            return entry.withPayout(result.prizeCents(), BigDecimal.valueOf(points, 2));
        }).toList());
        session.setSettings(session.getSettings().withPrizesByEntries());
    }

    /** Puntos por puesto del torneo, en centésimas: los que eligió el organizador o la escala de siempre. */
    static List<Long> points(Settings settings) {
        if (settings.prizePoints() == null) return pointsScale(settings.prizePlaces());
        return settings.prizePoints().stream().limit(settings.prizePlaces()).map(points -> points * 100L).toList();
    }

    /** Lo que suman los puestos desde {@code place} para {@code count} empatados, partido entre ellos. */
    private static long share(List<Long> byPlace, int place, int count, int tiedIndex) {
        long total = byPlace.stream().skip(place - 1L).limit(count).mapToLong(Long::longValue).sum();
        return total / count + (tiedIndex < total % count ? 1 : 0);
    }

    static Session view(PokerSession session, long now) {
        Settings settings = session.getSettings();
        List<Entry> entries = session.getEntries();
        List<Long> order = session.getEliminations();
        long pot = pot(session);
        List<Long> prizes = prizes(pot, settings, entries, session.getClosedAt());
        List<Long> points = points(settings, entries, session.getClosedAt());
        long forPlaying = settings.pointsFollowEntries() ? POINTS_FOR_PLAYING : 0;
        List<Result> results = session.getClosedAt() == null ? List.of() : entries.stream()
                .map(entry -> {
                    int index = order.indexOf(entry.playerId());
                    int place = index < 0 ? 1 : entries.size() - index;
                    int tiedCount = 1;
                    int tiedIndex = 0;
                    if (entry.place() != null) {
                        place = entry.place();
                        var tied = entries.stream().filter(other -> entry.place().equals(other.place()))
                                .sorted(Comparator.comparingLong(Entry::playerId)).toList();
                        tiedCount = tied.size();
                        tiedIndex = tied.indexOf(entry);
                    } else if (index < 0 && entry.finalChips() != null) {
                        var survivors = entries.stream().filter(other -> !order.contains(other.playerId())).toList();
                        place = 1 + (int) survivors.stream().filter(other -> other.finalChips() > entry.finalChips()).count();
                        var tied = survivors.stream().filter(other -> other.finalChips().equals(entry.finalChips()))
                                .sorted(Comparator.comparingLong(Entry::playerId)).toList();
                        tiedCount = tied.size();
                        tiedIndex = tied.indexOf(entry);
                    }
                    long prize = entry.prizeCents() != null ? entry.prizeCents()
                            : share(prizes, place, tiedCount, tiedIndex);
                    BigDecimal earned = entry.points() != null ? entry.points()
                            : BigDecimal.valueOf(forPlaying + share(points, place, tiedCount, tiedIndex), 2);
                    return new Result(entry.playerId(), entry.name(), place, paid(entry, settings),
                            prize, entry.rebuys(), entry.addOns(), entry.finalChips(), earned);
                })
                .sorted(Comparator.comparingInt(Result::place)).toList();
        long leftover = results.isEmpty() ? 0 : pot - results.stream().mapToLong(Result::prizeCents).sum();
        return new Session(session.getId(), session.getRevision(), session.getScheduledOn(),
                session.getStartedAt(), session.getClosedAt(), settings, entries, order,
                clockAt(session.getBlindClock(), settings.levels(), now), pot, prizes, results, leftover,
                Place.of(session.getPlaceName(), session.getPlaceAddress()), session.getStartTime(), session.getEdits(),
                points.stream().map(value -> (int) (value / 100)).toList());
    }

    /** Guarda dónde se juega; con null se queda sin lugar. */
    static void place(PokerSession session, Place place) {
        Place clean = place == null ? null : Place.of(place.name(), place.address());
        session.setPlaceName(clean == null ? null : clean.name());
        session.setPlaceAddress(clean == null ? null : clean.address());
    }
}
