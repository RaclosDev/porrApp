package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.BoardDTO.MatchSummary;
import app.porrapp.dto.BoardDTO.SideState;
import app.porrapp.dto.BoardDTO.SideSummary;
import app.porrapp.dto.BoardDTO.Value;
import app.porrapp.model.BoardEntry;
import app.porrapp.model.BoardEntryValue;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.repository.BoardEntryRepository;
import app.porrapp.repository.BoardEntryValueRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Carga partidas con sus lados y apuntes en pocas consultas y las convierte en vistas de la API. */
@Component
@RequiredArgsConstructor
public class BoardViews {

    private final BoardMatchSideRepository sides;
    private final BoardSidePlayerRepository sidePlayers;
    private final BoardEntryRepository entries;
    private final BoardEntryValueRepository values;
    private final ScoreTrackerPlayerRepository players;

    /** Una partida con todo lo que hace falta para calcularla. */
    public record MatchData(BoardMatch match, List<BoardMatchSide> sides, Map<Long, List<Long>> playersBySide,
                            List<BoardEntry> entries, Map<Long, List<BoardEntryValue>> valuesByEntry) {

        public List<Long> sideIds() {
            return sides.stream().map(BoardMatchSide::getId).toList();
        }

        public List<BoardRules.EntryInput> inputs() {
            return entries.stream().map(entry -> new BoardRules.EntryInput(
                    valuesByEntry.getOrDefault(entry.getId(), List.of()).stream()
                            .map(value -> new Value(value.getSideId(), value.getPoints(), value.isWon(),
                                    value.getExtras()))
                            .toList()))
                    .toList();
        }

        public BoardRules.Outcome outcome() {
            return BoardRules.evaluate(match.getSheet(), match.getRules(), sideIds(), inputs(), storedPlacements());
        }

        /** En una partida terminada mandan los puestos guardados (pueden haberse corregido a mano). */
        private Map<Long, Integer> storedPlacements() {
            if (match.isPlaying()) return Map.of();
            Map<Long, Integer> stored = new HashMap<>();
            for (BoardMatchSide side : sides) if (side.getPlacement() != null) stored.put(side.getId(), side.getPlacement());
            return stored;
        }

        public List<Long> playerIds() {
            return sides.stream().flatMap(side -> playersBySide.getOrDefault(side.getId(), List.of()).stream()).toList();
        }
    }

    public MatchData load(BoardMatch match) {
        return loadAll(List.of(match)).get(match.getId());
    }

    public Map<Long, MatchData> loadAll(Collection<BoardMatch> matches) {
        if (matches.isEmpty()) return Map.of();
        List<Long> matchIds = matches.stream().map(BoardMatch::getId).toList();
        Map<Long, List<BoardMatchSide>> sidesByMatch = sides.findByMatchIdInOrderBySeatAsc(matchIds).stream()
                .collect(Collectors.groupingBy(BoardMatchSide::getMatchId));
        List<Long> sideIds = sidesByMatch.values().stream().flatMap(List::stream).map(BoardMatchSide::getId).toList();
        Map<Long, List<Long>> playersBySide = sideIds.isEmpty() ? Map.of()
                : sidePlayers.findBySideIdIn(sideIds).stream().collect(Collectors.groupingBy(BoardSidePlayer::getSideId,
                Collectors.mapping(BoardSidePlayer::getPlayerId, Collectors.toList())));
        Map<Long, List<BoardEntry>> entriesByMatch = entries.findByMatchIdIn(matchIds).stream()
                .sorted(Comparator.comparingInt(BoardEntry::getNumber).thenComparing(BoardEntry::getId))
                .collect(Collectors.groupingBy(BoardEntry::getMatchId));
        List<Long> entryIds = entriesByMatch.values().stream().flatMap(List::stream).map(BoardEntry::getId).toList();
        Map<Long, List<BoardEntryValue>> valuesByEntry = entryIds.isEmpty() ? Map.of()
                : values.findByEntryIdIn(entryIds).stream().collect(Collectors.groupingBy(BoardEntryValue::getEntryId));
        Map<Long, MatchData> result = new LinkedHashMap<>();
        for (BoardMatch match : matches) {
            result.put(match.getId(), new MatchData(match, sidesByMatch.getOrDefault(match.getId(), List.of()),
                    playersBySide, entriesByMatch.getOrDefault(match.getId(), List.of()), valuesByEntry));
        }
        return result;
    }

    public Map<Long, ScoreTrackerPlayer> players(Long leagueId) {
        return players.findByLeagueIdOrderByPositionAsc(leagueId).stream()
                .collect(Collectors.toMap(ScoreTrackerPlayer::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
    }

    public MatchSummary summary(MatchData data, String gameName, LocalDate playedOn) {
        BoardMatch match = data.match();
        BoardRules.Outcome outcome = data.outcome();
        List<SideSummary> list = new ArrayList<>();
        for (BoardMatchSide side : data.sides()) {
            SideState state = outcome.side(side.getId());
            boolean done = !match.isPlaying();
            list.add(new SideSummary(side.getId(), side.getName(), data.playersBySide().getOrDefault(side.getId(), List.of()),
                    done && side.getFinalTotal() != null ? side.getFinalTotal() : state.total(),
                    done ? side.getPlacement() : (data.entries().isEmpty() ? null : state.placement()),
                    done ? side.getLeaguePoints() : null));
        }
        return new MatchSummary(match.getId(), match.getGameId(), gameName, match.getSheet(), match.getStatus(),
                match.getNumber(), playedOn, list, data.entries().size(), match.getTournamentRound(),
                match.getStartedAt(), match.isPlaying() ? null : match.getFinishedAt());
    }

    public BoardDTO.Match full(MatchData data, BoardGame game, String leagueName, LocalDate playedOn,
                               Map<Long, ScoreTrackerPlayer> roster, boolean canEdit, boolean canReopen,
                               boolean canDelete, boolean showToken) {
        BoardMatch match = data.match();
        BoardRules.Outcome outcome = data.outcome();
        List<BoardDTO.Side> sideViews = data.sides().stream().map(side -> {
            List<Long> ids = data.playersBySide().getOrDefault(side.getId(), List.of());
            List<String> names = ids.stream().map(id -> roster.containsKey(id) ? roster.get(id).getName() : "?").toList();
            return new BoardDTO.Side(side.getId(), side.getSeat(), side.getName(), ids, names, side.getFields(),
                    side.getPlacement(), side.getLeaguePoints());
        }).toList();
        List<BoardDTO.Entry> entryViews = new ArrayList<>();
        for (int i = 0; i < data.entries().size(); i++) {
            BoardEntry entry = data.entries().get(i);
            Integer set = i < outcome.entrySets().size() ? outcome.entrySets().get(i) : null;
            entryViews.add(new BoardDTO.Entry(entry.getId(), entry.getNumber(), set, entry.getNote(),
                    data.valuesByEntry().getOrDefault(entry.getId(), List.of()).stream()
                            .map(value -> new Value(value.getSideId(), value.getPoints(), value.isWon(), value.getExtras()))
                            .toList(),
                    entry.getCreatedAt()));
        }
        return new BoardDTO.Match(match.getId(), match.getLeagueId(), leagueName, match.getNightId(), playedOn,
                match.getNumber(), match.getGameId(), game == null ? "Juego" : game.getName(), match.getSheet(),
                match.getRules(), match.getFields(), match.getStatus(), match.getVersion(), match.getTournamentRound(),
                sideViews, entryViews, outcome.state(), canEdit, canReopen, canDelete,
                showToken ? match.getWatchToken() : null, match.getStartedAt(), match.isPlaying() ? null : match.getFinishedAt());
    }
}
