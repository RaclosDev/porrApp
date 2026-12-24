package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** Dos dispositivos con el mismo cuadro a la vista: cada envío lleva el cuadro entero y no debe pisar lo del otro. */
final class KnockoutMerge {
    private KnockoutMerge() {}

    /**
     * Deja en {@code incoming} lo guardado en los cruces que ese dispositivo no ha tocado (llegan igual que en lo que
     * creía guardado) y que otro cambió mientras tanto.
     *
     * @param finalRound posición de la final, de donde sale el campeón
     */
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
