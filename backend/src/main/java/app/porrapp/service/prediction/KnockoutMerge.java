package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.ToIntBiFunction;

/** Dos dispositivos con el mismo cuadro a la vista: cada envío lleva el cuadro entero y no debe pisar lo del otro. */
final class KnockoutMerge {
    private KnockoutMerge() {}

    /**
     * Deja en {@code incoming} lo guardado en los cruces que ese dispositivo no ha tocado (llegan igual que en lo que
     * creía guardado) y que otro cambió mientras tanto.
     *
     * @param finalRound posición de la final, de donde sale el campeón
     */
    static void keepOthersInDraw(PredictionDataDTO saved, PredictionDataDTO incoming, int finalRound) {
        if (sentUnloaded(incoming)) {
            incoming.setKnownRounds(List.of());
            incoming.setKnownSeriesGames(List.of());
        }
        keepOthers(saved, incoming, finalRound);
    }

    /**
     * Una web antigua podía enviar lo recién tocado con el cuadro aún sin cargar: llega alguna elección nueva, ninguna
     * de las que creía guardadas y dos o más vacías. Quien quita elecciones de una en una no llega a eso.
     */
    private static boolean sentUnloaded(PredictionDataDTO incoming) {
        if (Boolean.TRUE.equals(incoming.getRemovalsMeant())) return false;
        List<List<String>> picks = copy(incoming.getCustomRounds());
        List<List<String>> known = copy(incoming.getKnownRounds());
        int missing = 0;
        boolean any = picks.stream().flatMap(List::stream).anyMatch(Objects::nonNull);
        for (int round = 0; round < known.size(); round++) {
            for (int tie = 0; tie < known.get(round).size(); tie++) {
                String before = known.get(round).get(tie);
                if (before == null) continue;
                String now = at(picks, round, tie);
                if (before.equals(now)) return false;
                if (now == null) missing++;
            }
        }
        return any && missing > 1;
    }

    static void keepOthers(PredictionDataDTO saved, PredictionDataDTO incoming, int finalRound) {
        List<List<String>> picks = copy(incoming.getCustomRounds());
        List<List<Integer>> games = copy(incoming.getCustomSeriesGames());
        List<List<String>> savedPicks = copy(saved.getCustomRounds());
        boolean changed = false;
        for (int round = 0; round < savedPicks.size() || round < picks.size(); round++) {
            int ties = Math.max(size(savedPicks, round), size(picks, round));
            for (int tie = 0; tie < ties; tie++) {
                String pick = at(savedPicks, round, tie);
                Integer length = at(saved.getCustomSeriesGames(), round, tie);
                boolean untouched = Objects.equals(at(picks, round, tie), at(incoming.getKnownRounds(), round, tie))
                        && Objects.equals(at(games, round, tie), at(incoming.getKnownSeriesGames(), round, tie));
                boolean same = Objects.equals(at(picks, round, tie), pick) && Objects.equals(at(games, round, tie), length);
                if (!untouched || same) continue;
                set(picks, round, tie, ties, pick);
                set(games, round, tie, ties, length);
                changed = true;
            }
        }
        if (!changed) return;
        while (!picks.isEmpty() && picks.getLast().stream().allMatch(Objects::isNull)) picks.removeLast();
        while (games.size() > picks.size()) games.removeLast();
        incoming.setCustomRounds(picks);
        incoming.setCustomSeriesGames(games.stream().flatMap(List::stream).allMatch(Objects::isNull) ? null : games);
        incoming.setChampion(at(picks, finalRound, 0));
    }

    /**
     * Lo mismo en un cuadro propio, que se guarda entero: sus grupos y sus cruces. Si lo de los dos no encaja (uno
     * tumbó a quien el otro hacía pasar), vale el equipo que llega y su camino.
     */
    static void keepOthersInBracket(PredictionDataDTO saved, PredictionDataDTO incoming) {
        keepOtherGroups(saved, incoming);
        List<List<String>> mine = copy(incoming.getCustomRounds());
        // Con otros cruces (el administrador los cambió) no se puede comparar.
        if (incoming.getKnownRounds() == null || mine.isEmpty() || !sameShape(copy(saved.getCustomRounds()), mine)) return;
        keepOthers(saved, incoming, mine.size() - 1);
        List<List<String>> merged = copy(incoming.getCustomRounds());
        for (int round = 1; round < merged.size(); round++) {
            for (int tie = 0; tie < merged.get(round).size(); tie++) {
                String pick = at(merged, round, tie);
                if (Objects.equals(pick, at(merged, round - 1, tie * 2))
                        || Objects.equals(pick, at(merged, round - 1, tie * 2 + 1))) continue;
                String team = at(mine, round, tie);
                merged.get(round).set(tie, team);
                // Hacia abajo por donde lo hacía pasar este móvil, hasta donde ya pasa.
                for (int below = round - 1, slot = tie; below >= 0; below--) {
                    slot = Objects.equals(at(mine, below, slot * 2), team) ? slot * 2 : slot * 2 + 1;
                    if (slot >= merged.get(below).size() || Objects.equals(merged.get(below).get(slot), team)) break;
                    merged.get(below).set(slot, team);
                }
            }
        }
        incoming.setCustomRounds(merged);
        incoming.setChampion(at(merged, merged.size() - 1, 0));
    }

    private static void keepOtherGroups(PredictionDataDTO saved, PredictionDataDTO incoming) {
        if (incoming.getKnownGroups() == null || incoming.getGroups() == null || saved.getGroups() == null) return;
        Map<String, List<String>> groups = new LinkedHashMap<>(incoming.getGroups());
        saved.getGroups().forEach((group, order) -> {
            if (Objects.equals(groups.get(group), incoming.getKnownGroups().get(group))) groups.put(group, order);
        });
        incoming.setGroups(groups);
    }

    /** Mismas rondas con los mismos cruces, y nada por elegir en lo guardado. */
    private static boolean sameShape(List<List<String>> saved, List<List<String>> mine) {
        if (saved.size() != mine.size()) return false;
        for (int round = 0; round < mine.size(); round++) {
            if (saved.get(round).size() != mine.get(round).size() || saved.get(round).contains(null)) return false;
        }
        return true;
    }

    /**
     * Lo mismo en las zonas de una temporada completa, equipo a equipo. Si entre los dos no caben en una zona, valen
     * los que llegan.
     *
     * @param places plazas de una zona, por tabla y zona
     */
    static void keepOtherZones(PredictionDataDTO saved, PredictionDataDTO incoming, ToIntBiFunction<String, String> places) {
        if (incoming.getKnownStandings() == null || incoming.getStandings() == null || saved.getStandings() == null) return;
        Map<String, Map<String, List<Long>>> merged = new LinkedHashMap<>(incoming.getStandings());
        java.util.Set<String> tables = new java.util.LinkedHashSet<>(merged.keySet());
        tables.addAll(saved.getStandings().keySet());
        for (String table : tables) {
            Map<String, List<Long>> zones = new LinkedHashMap<>();
            if (merged.get(table) != null) {
                merged.get(table).forEach((zone, teams) -> zones.put(zone, new ArrayList<>(teams == null ? List.of() : teams)));
            }
            Map<Long, String> mine = zoneByTeam(incoming.getStandings().get(table));
            Map<Long, String> known = zoneByTeam(incoming.getKnownStandings().get(table));
            Map<Long, String> theirs = zoneByTeam(saved.getStandings().get(table));
            java.util.Set<Long> changed = new java.util.LinkedHashSet<>(theirs.keySet());
            changed.addAll(mine.keySet());
            changed.removeIf(team -> !Objects.equals(mine.get(team), known.get(team))
                    || Objects.equals(mine.get(team), theirs.get(team)));
            zones.values().forEach(teams -> teams.removeAll(changed));
            for (Long team : changed) {
                for (String zone : java.util.Arrays.asList(theirs.get(team), mine.get(team))) {
                    if (zone == null && theirs.get(team) == null) break;
                    if (zone == null) continue;
                    List<Long> teams = zones.computeIfAbsent(zone, key -> new ArrayList<>());
                    if (teams.size() >= places.applyAsInt(table, zone)) continue;
                    teams.add(team);
                    break;
                }
            }
            merged.put(table, zones);
        }
        incoming.setStandings(merged);
    }

    private static Map<Long, String> zoneByTeam(Map<String, List<Long>> zones) {
        Map<Long, String> byTeam = new LinkedHashMap<>();
        if (zones != null) zones.forEach((zone, teams) -> {
            if (teams != null) teams.forEach(team -> byTeam.put(team, zone));
        });
        return byTeam;
    }

    private static <T> List<List<T>> copy(List<List<T>> rounds) {
        List<List<T>> copy = new ArrayList<>();
        if (rounds != null) rounds.forEach(row -> copy.add(row == null ? new ArrayList<>() : new ArrayList<>(row)));
        return copy;
    }

    private static int size(List<? extends List<?>> rounds, int round) {
        return round < rounds.size() ? rounds.get(round).size() : 0;
    }

    private static <T> T at(List<List<T>> rounds, int round, int tie) {
        return rounds != null && round >= 0 && round < rounds.size() && rounds.get(round) != null && tie < rounds.get(round).size()
                ? rounds.get(round).get(tie) : null;
    }

    private static <T> void set(List<List<T>> rounds, int round, int tie, int ties, T value) {
        while (rounds.size() <= round) rounds.add(new ArrayList<>());
        List<T> row = rounds.get(round);
        while (row.size() < ties) row.add(null);
        row.set(tie, value);
    }
}
