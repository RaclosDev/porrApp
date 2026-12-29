package app.porrapp.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

public final class PokerDTO {
    /** Tope de un premio fijo: 10 millones de euros. */
    public static final long MAX_PRIZE_CENTS = 1_000_000_000L;
    /** Jugadores por torneo. */
    public static final int MAX_ENTRIES = 100;

    private PokerDTO() {
    }

    public record CreateLeague(@NotBlank @Size(max = 60) String name, @NotNull UUID creationKey) {
    }

    /**
     * {@code time}: hora de empezar («21:00»); null si no se ha dicho. {@code creationKey}: la misma al repetir el
     * envío; null desde una web antigua.
     */
    public record CreateSession(@NotNull LocalDate date, @NotNull @Valid Settings settings, @Valid Place place,
                                @JsonFormat(pattern = "HH:mm") LocalTime time, UUID creationKey) {
        public CreateSession(LocalDate date, Settings settings) {
            this(date, settings, null, null, null);
        }

        public CreateSession(LocalDate date, Settings settings, Place place) {
            this(date, settings, place, null, null);
        }

        public CreateSession(LocalDate date, Settings settings, Place place, LocalTime time) {
            this(date, settings, place, time, null);
        }
    }

    public record EditSession(@NotNull LocalDate date, @NotNull @Valid Settings settings,
                              @NotNull @Min(0) Long revision, @Valid Place place,
                              @JsonFormat(pattern = "HH:mm") LocalTime time) {
        public EditSession(LocalDate date, Settings settings, Long revision) {
            this(date, settings, revision, null, null);
        }

        public EditSession(LocalDate date, Settings settings, Long revision, Place place) {
            this(date, settings, revision, place, null);
        }
    }

    /** Dónde se juega un torneo: un nombre corto y, si se quiere, la dirección para abrirla en un mapa. */
    public record Place(@NotBlank @Size(max = 60) String name, @Size(max = 200) String address) {
        /** Con los espacios recortados; null si no hay nombre ni dirección. */
        public static Place of(String name, String address) {
            String cleanName = name == null ? "" : name.strip();
            String cleanAddress = address == null ? "" : address.strip();
            if (cleanName.isEmpty() && cleanAddress.isEmpty()) return null;
            return new Place(cleanName.isEmpty() ? cleanAddress : cleanName,
                    cleanName.isEmpty() || cleanAddress.isEmpty() ? null : cleanAddress);
        }
    }

    /**
     * Corrección de un torneo cerrado: fecha, jugadores en el orden final (del 1.º al último) y, si vienen,
     * lo que costaron la entrada, la recompra y el add-on. Lo que llegue a null se queda como estaba.
     * Con {@code clearChips} se quitan las fichas finales: los que seguían en la mesa quedan como en un
     * pacto sin contarlas.
     */
    public record EditResults(@NotNull LocalDate date, @NotNull @Min(0) Long revision,
                              @NotNull @Size(min = 1, max = 100) List<@NotNull @Valid ResultEdit> standings,
                              @Min(0) @Max(1000000) Integer buyInCents,
                              @Min(0) @Max(1000000) Integer rebuyCostCents,
                              @Min(0) @Max(1000000) Integer addOnCostCents,
                              Boolean clearChips) {
        public EditResults(LocalDate date, Long revision, List<ResultEdit> standings) {
            this(date, revision, standings, null, null, null, null);
        }

        public EditResults(LocalDate date, Long revision, List<ResultEdit> standings, Integer buyInCents,
                           Integer rebuyCostCents, Integer addOnCostCents) {
            this(date, revision, standings, buyInCents, rebuyCostCents, addOnCostCents, null);
        }
    }

    /**
     * Un jugador del torneo corregido; con premio y puntos fija los suyos en vez de calcularlos por el puesto.
     * Con {@code place} dice en qué puesto queda (los empatados, el mismo); sin él lo da el orden de la lista.
     */
    public record ResultEdit(@Min(1) long playerId, @Min(0) @Max(99) int rebuys, @Min(0) @Max(99) int addOns,
                             @Min(0) @Max(MAX_PRIZE_CENTS) Long prizeCents,
                             @DecimalMin("0") @DecimalMax("1000") @Digits(integer = 4, fraction = 2) BigDecimal points,
                             @Min(1) @Max(MAX_ENTRIES) Integer place) {
        public ResultEdit(long playerId, int rebuys, int addOns) {
            this(playerId, rebuys, addOns, null, null, null);
        }

        public ResultEdit(long playerId, int rebuys, int addOns, Long prizeCents, BigDecimal points) {
            this(playerId, rebuys, addOns, prizeCents, points, null);
        }
    }

    public record Organizing(@NotNull Boolean everyoneOrganizes) {
    }

    public record Reopen(@NotNull @Min(0) Long revision) {
    }

    /** Quién soy: un invitado sin cuenta o, si soy nuevo, mi propio jugador. */
    public record Claim(@NotNull @Min(1) Long playerId) {
    }

    public record Attendance(@Min(1) Long playerId, @NotNull Boolean attending) {
    }

    public record Command(@NotNull Action action, @NotNull @Min(0) Long revision, @Min(1) Long playerId,
                          @Size(max = MAX_ENTRIES) List<@NotNull @Valid FinalStack> finalStacks,
                          @Size(min = 1, max = 20) List<@NotNull @Min(1) @Max(100) Integer> prizeShares,
                          /** Reparto en cantidades fijas (céntimos por puesto); excluye a {@code prizeShares}. */
                          @Size(min = 1, max = 20) List<@NotNull @Min(1) @Max(MAX_PRIZE_CENTS) Long> prizeAmounts,
                          /**
                           * Al cerrar: lo que se lleva cada jugador en dinero y en puntos, elegido a mano. No se
                           * comprueba que sume el bote; lo que no se reparte queda como sobrante.
                           */
                          @Size(min = 1, max = MAX_ENTRIES) List<@NotNull @Valid Payout> payouts,
                          /** SWAP_PLAYER: jugador de la liga que ocupa el sitio de {@code playerId}. */
                          @Min(1) Long newPlayerId,
                          /** SWAP_PLAYER: nombre de un invitado nuevo, si no se elige a nadie de la liga. */
                          @Size(min = 1, max = 40) String guestName,
                          /** SET_EXTRAS: recompras y add-ons que se fijan. */
                          @Min(0) @Max(99) Integer rebuys, @Min(0) @Max(99) Integer addOns,
                          /** SET_CLOCK: nivel (desde 0) y milisegundos que le quedan. */
                          @Min(0) @Max(29) Integer level, @Min(0) @Max(86400000) Long remainingMs,
                          /** SET_ELIMINATIONS: quién ha caído y en qué orden; el primero es el primero en caer. */
                          @Size(max = MAX_ENTRIES) List<@NotNull @Min(1) Long> order,
                          /**
                           * Recompra, add-on o eliminación: cómo se veía a {@code playerId} al marcarlo. Si sigue
                           * igual, la marca vale aunque la mesa haya cambiado por otro jugador; sin él (webs
                           * antiguas) manda {@code revision}.
                           */
                          @Valid Seen seen) {
        public Command(Action action, Long revision, Long playerId, List<FinalStack> finalStacks,
                       List<Integer> prizeShares, List<Long> prizeAmounts, List<Payout> payouts, Long newPlayerId,
                       String guestName, Integer rebuys, Integer addOns, Integer level, Long remainingMs,
                       List<Long> order) {
            this(action, revision, playerId, finalStacks, prizeShares, prizeAmounts, payouts, newPlayerId, guestName,
                    rebuys, addOns, level, remainingMs, order, null);
        }

        public static Command mark(Action action, Long revision, Long playerId, Seen seen) {
            return new Command(action, revision, playerId, null, null, null, null, null, null, null, null, null,
                    null, null, seen);
        }

        public Command(Action action, Long revision, Long playerId, List<FinalStack> finalStacks,
                       List<Integer> prizeShares, List<Long> prizeAmounts, List<Payout> payouts) {
            this(action, revision, playerId, finalStacks, prizeShares, prizeAmounts, payouts, null, null, null, null,
                    null, null, null);
        }

        public Command(Action action, Long revision, Long playerId) {
            this(action, revision, playerId, null, null, null, null, null, null, null, null, null, null, null);
        }

        public Command(Action action, Long revision, Long playerId, List<FinalStack> finalStacks,
                       List<Integer> prizeShares, List<Long> prizeAmounts) {
            this(action, revision, playerId, finalStacks, prizeShares, prizeAmounts, null, null, null, null, null, null, null, null);
        }

        public Command(Action action, Long revision, Long playerId, List<FinalStack> finalStacks) {
            this(action, revision, playerId, finalStacks, null, null, null, null, null, null, null, null, null, null);
        }

        public static Command setExtras(Long revision, Long playerId, int rebuys, int addOns) {
            return new Command(Action.SET_EXTRAS, revision, playerId, null, null, null, null, null, null,
                    rebuys, addOns, null, null, null);
        }

        public static Command swap(Long revision, Long playerId, Long newPlayerId, String guestName) {
            return new Command(Action.SWAP_PLAYER, revision, playerId, null, null, null, null, newPlayerId,
                    guestName, null, null, null, null, null);
        }

        public static Command setClock(Long revision, int level, long remainingMs) {
            return new Command(Action.SET_CLOCK, revision, null, null, null, null, null, null, null, null, null,
                    level, remainingMs, null);
        }

        public static Command setEliminations(Long revision, List<Long> order) {
            return new Command(Action.SET_ELIMINATIONS, revision, null, null, null, null, null, null, null, null, null,
                    null, null, order);
        }

        public Command(Action action, Long revision, Long playerId, List<FinalStack> finalStacks,
                       List<Integer> prizeShares) {
            this(action, revision, playerId, finalStacks, prizeShares, null, null, null, null, null, null, null, null, null);
        }
    }

    /** Lo que se veía de un jugador al marcarle algo: sus recompras, sus add-ons y si ya había caído. */
    public record Seen(@NotNull @Min(0) Integer rebuys, @NotNull @Min(0) Integer addOns, @NotNull Boolean out) {
    }

    /** Premio en céntimos y puntos (hasta dos decimales) de un jugador al cerrar el torneo. */
    public record Payout(@Min(1) long playerId, @Min(0) @Max(MAX_PRIZE_CENTS) long prizeCents,
                         @NotNull @DecimalMin("0") @DecimalMax("1000") @Digits(integer = 4, fraction = 2)
                         BigDecimal points) {
    }

    public record FinalStack(@Min(1) long playerId, @Min(0) @Max(9000000000L) long chips) {
    }

    public enum Action {
        START, PAUSE, RESUME, NEXT_LEVEL, REBUY, ADD_ON, UNDO_REBUY, UNDO_ADD_ON, ELIMINATE, UNDO_ELIMINATION, SET_PRIZES, CLOSE, CANCEL,
        /** Edición del organizador o la administración: no respetan cortes ni límites. */
        SET_EXTRAS, SWAP_PLAYER, SET_CLOCK, SET_ELIMINATIONS
    }

    public record Settings(@Min(0) @Max(1000000) int buyInCents,
                           @Min(1) @Max(10000000) int startingChips,
                           @Valid Extra rebuy, @Valid Extra addOn,
                           @NotNull @Size(min = 1, max = 20) List<@NotNull @Min(1) @Max(100) Integer> prizeShares,
                           @NotNull @Size(min = 1, max = 30) List<@NotNull @Valid BlindLevel> levels,
                           /** Cantidades fijas por puesto en céntimos; null si el reparto va por porcentajes. */
                           @Size(min = 1, max = 20) List<@NotNull @Min(1) @Max(MAX_PRIZE_CENTS) Long> prizeAmounts,
                           /** Cómo se sugieren los puntos de un pacto; null equivale a {@link PactPoints#EQUAL}. */
                           PactPoints pactPoints,
                           /** Redondeo del dinero sugerido al cerrar, en céntimos; null equivale a 1 €. */
                           @Min(1) @Max(100000) Integer roundingCents,
                           /** Puntos de liga enteros por puesto; null usa la escala de siempre (5-3-1). */
                           @Size(min = 1, max = 20) List<@NotNull @Min(0) @Max(1000) Integer> prizePoints,
                           /**
                            * Reparto según entradas: cuántos cobran y cuánto sale de las entradas (con recompras y
                            * add-ons) y los puntos son uno por jugador más uno por entrada, para los que cobran.
                            * Manda sobre {@code prizeShares}, {@code prizeAmounts} y {@code prizePoints}.
                            */
                           Boolean prizesByEntries,
                           /**
                            * El dinero se cambió a mano en un torneo según entradas: los puntos siguen yendo según
                            * entradas y lo que no se reparte queda aparte, como antes del cambio.
                            */
                           Boolean pointsByEntries) {
        public Settings(int buyInCents, int startingChips, Extra rebuy, Extra addOn, List<Integer> prizeShares,
                        List<BlindLevel> levels, List<Long> prizeAmounts, PactPoints pactPoints,
                        Integer roundingCents, List<Integer> prizePoints, Boolean prizesByEntries) {
            this(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, prizeAmounts, pactPoints,
                    roundingCents, prizePoints, prizesByEntries, null);
        }

        public Settings(int buyInCents, int startingChips, Extra rebuy, Extra addOn, List<Integer> prizeShares,
                        List<BlindLevel> levels, List<Long> prizeAmounts, PactPoints pactPoints,
                        Integer roundingCents, List<Integer> prizePoints) {
            this(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, prizeAmounts, pactPoints,
                    roundingCents, prizePoints, null);
        }

        public Settings(int buyInCents, int startingChips, Extra rebuy, Extra addOn, List<Integer> prizeShares,
                        List<BlindLevel> levels, List<Long> prizeAmounts, PactPoints pactPoints,
                        Integer roundingCents) {
            this(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, prizeAmounts, pactPoints,
                    roundingCents, null);
        }

        public boolean byEntries() {
            return Boolean.TRUE.equals(prizesByEntries);
        }

        /** Los puntos van según entradas, aunque el dinero se haya cambiado a mano. */
        public boolean pointsFollowEntries() {
            return byEntries() || Boolean.TRUE.equals(pointsByEntries);
        }

        public Settings(int buyInCents, int startingChips, Extra rebuy, Extra addOn, List<Integer> prizeShares,
                        List<BlindLevel> levels) {
            this(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, null);
        }

        public Settings(int buyInCents, int startingChips, Extra rebuy, Extra addOn, List<Integer> prizeShares,
                        List<BlindLevel> levels, List<Long> prizeAmounts) {
            this(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, prizeAmounts, null, null);
        }

        /** El mismo torneo con otros precios de entrada, recompra y add-on. */
        public Settings withCosts(int newBuyIn, Integer rebuyCost, Integer addOnCost) {
            Extra newRebuy = rebuy == null || rebuyCost == null ? rebuy
                    : new Extra(rebuyCost, rebuy.chips(), rebuy.limit(), rebuy.throughLevel());
            Extra newAddOn = addOn == null || addOnCost == null ? addOn
                    : new Extra(addOnCost, addOn.chips(), addOn.limit(), addOn.throughLevel());
            return new Settings(newBuyIn, startingChips, newRebuy, newAddOn, prizeShares, levels, prizeAmounts,
                    pactPoints, roundingCents, prizePoints, prizesByEntries, pointsByEntries);
        }

        /** El mismo torneo con otro reparto del bote, elegido a mano: solo cambia el dinero, no los puntos. */
        public Settings withPrizes(List<Integer> shares, List<Long> amounts) {
            return new Settings(buyInCents, startingChips, rebuy, addOn, shares, levels, amounts, pactPoints,
                    roundingCents, prizePoints, null, pointsFollowEntries() ? true : null);
        }

        /** El mismo torneo sin las cantidades fijas: vuelve al reparto que tenía al prepararlo. */
        public Settings withoutAmounts() {
            return pointsFollowEntries()
                    ? new Settings(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, null, pactPoints,
                            roundingCents, prizePoints, true)
                    : withPrizes(prizeShares, null);
        }

        /** El mismo torneo repartiendo según las entradas. */
        public Settings withPrizesByEntries() {
            return new Settings(buyInCents, startingChips, rebuy, addOn, prizeShares, levels, prizeAmounts,
                    pactPoints, roundingCents, prizePoints, true);
        }

        /** Puestos con premio, sea cual sea el modo del reparto. */
        public int prizePlaces() {
            return prizeAmounts != null ? prizeAmounts.size() : prizeShares.size();
        }
    }

    /** Reparto sugerido de los puntos cuando los que siguen en la mesa pactan. */
    public enum PactPoints {
        /** A partes iguales: si quieren pelear por los puntos, que no pacten. */
        EQUAL,
        /** Según el ICM de las fichas finales, como el dinero. */
        ICM
    }

    public record Extra(@Min(0) @Max(1000000) int costCents,
                        @Min(1) @Max(10000000) int chips,
                        /** Máximo por jugador; null si no tiene límite. */
                        @Min(1) @Max(20) Integer limit,
                        @Min(1) @Max(30) int throughLevel) {
    }

    public record BlindLevel(@Min(1) @Max(120) int minutes,
                             @Min(0) @Max(10000000) int small,
                             @Min(0) @Max(10000000) int big,
                             @Min(0) @Max(10000000) int ante) {
    }

    /** {@code won} solo existe si lo paró la última eliminación: al deshacerla, sigue en marcha. */
    public record BlindClock(int level, Long endsAt, long remainingMs,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Boolean won) {
        public BlindClock(int level, Long endsAt, long remainingMs) {
            this(level, endsAt, remainingMs, null);
        }
    }

    /**
     * Jugador de un torneo. {@code prizeCents} y {@code points} solo existen si al cerrar se eligió a mano
     * lo que se lleva cada uno; si no, salen del puesto.
     */
    public record Entry(long playerId, String name, int rebuys, int addOns, Long finalChips, Long prizeCents,
                        BigDecimal points,
                        /** Puesto corregido a mano tras cerrar; null, el que sale de la mesa y de las fichas. */
                        @JsonInclude(JsonInclude.Include.NON_NULL) Integer place) {
        public Entry(long playerId, String name, int rebuys, int addOns) {
            this(playerId, name, rebuys, addOns, null);
        }

        public Entry(long playerId, String name, int rebuys, int addOns, Long finalChips) {
            this(playerId, name, rebuys, addOns, finalChips, null, null, null);
        }

        public Entry renamed(String newName) {
            return new Entry(playerId, newName, rebuys, addOns, finalChips, prizeCents, points, place);
        }

        public Entry withFinalChips(Long chips) {
            return new Entry(playerId, name, rebuys, addOns, chips, prizeCents, points, place);
        }

        public Entry withExtras(int newRebuys, int newAddOns) {
            return new Entry(playerId, name, newRebuys, newAddOns, finalChips, prizeCents, points, place);
        }

        public Entry withPayout(long prize, BigDecimal newPoints) {
            return new Entry(playerId, name, rebuys, addOns, finalChips, prize, newPoints, place);
        }

        public Entry withPlace(Integer newPlace) {
            return new Entry(playerId, name, rebuys, addOns, finalChips, prizeCents, points, newPlace);
        }

        public Entry rebuy() {
            return new Entry(playerId, name, rebuys + 1, addOns);
        }

        public Entry addOn() {
            return new Entry(playerId, name, rebuys, addOns + 1);
        }

        public Entry undoExtra(boolean rebuy) {
            return new Entry(playerId, name, rebuys - (rebuy ? 1 : 0), addOns - (rebuy ? 0 : 1));
        }
    }

    /**
     * {@code separable}: su cuenta ya dijo quién es y la administración puede corregirlo. {@code left}: tiene cuenta,
     * pero ya no está en la liga (se fue o lo expulsaron).
     */
    public record Player(long id, String name, boolean guest, Long userId, String avatarUrl, boolean separable,
                         boolean left) {
    }

    public record Result(long playerId, String name, int place, long paidCents, long prizeCents,
                         int rebuys, int addOns, Long finalChips, BigDecimal points) {
    }

    public record Session(long id, long revision, LocalDate date, Long startedAt, Long closedAt,
                          Settings settings, List<Entry> entries, List<Long> eliminations,
                          BlindClock clock, long potCents, List<Long> prizes, List<Result> results,
                          /** Bote menos lo repartido al cerrar; negativo si se repartió más que el bote. */
                          long leftoverCents,
                          /** Dónde se juega; null si no se ha dicho. */
                          Place place,
                          /** Hora de empezar; null si no se ha dicho. */
                          @JsonFormat(pattern = "HH:mm") LocalTime time,
                          /** Correcciones a mano del organizador, de la más antigua a la más reciente. */
                          List<Edit> edits,
                          /** Puntos de liga de cada puesto, sin el de presentarse. */
                          List<Integer> placePoints) {
    }

    /**
     * Un eliminado que volvió a la mesa con una recompra.
     *
     * @param rebuys recompras que llevaba contando esa; deshacer justo esa lo devuelve a los eliminados
     * @param after  quiénes habían caído antes que él
     */
    public record Comeback(long playerId, int rebuys, List<Long> after) {
    }

    /** Una corrección a mano: cuándo, quién y qué. */
    public record Edit(long at, String by, String text) {
    }

    public record LeagueView(long id, String name, String joinCode, boolean owner, boolean admin,
                             /** Puede corregir a mano la mesa en juego: organizador por rol o administración. */
                             boolean editor,
                             /** Todos los miembros organizan los torneos, no solo la administración. */
                             boolean everyoneOrganizes,
                             /** Plan de la liga (FREE, LIGA, CLUB, CUSTOM) y su tope de jugadores por torneo. */
                             String plan, int maxEntries,
                             /** Música en la TV: solo en las ligas que la tienen activada. */
                             boolean music, Long myPlayerId,
                             List<Player> players, Session current, List<Session> upcoming, long serverNow,
                             /** Aún puedo decir qué invitado soy: mi jugador lo creó la app al entrar y queda alguno que pueda ser. */
                             boolean canSayWho,
                             /** Solo al abrir inscripciones: cuál es el torneo que se acaba de abrir. */
                             @JsonInclude(JsonInclude.Include.NON_NULL) Long openedId) {
        public LeagueView opened(long sessionId) {
            return new LeagueView(id, name, joinCode, owner, admin, editor, everyoneOrganizes, plan, maxEntries, music,
                    myPlayerId, players, current, upcoming, serverNow, canSayWho, sessionId);
        }
    }

    public record Track(String videoId, String title, String channel) {
    }

    public record MusicSearch(boolean available, List<Track> results) {
    }

    public record AddTrack(@NotBlank @Size(max = 11) String videoId, @NotBlank @Size(max = 150) String title,
                           @Size(max = 100) String channel) {
    }

    public record QueuedTrack(long id, String videoId, String title, String channel, String addedBy,
                              boolean removable) {
    }

    public record MusicQueue(boolean organizer, boolean searchAvailable, List<QueuedTrack> items) {
    }
}
