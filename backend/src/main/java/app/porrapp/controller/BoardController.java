package app.porrapp.controller;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.StatusResponse;
import app.porrapp.service.board.BoardLeagueService;
import app.porrapp.service.board.BoardMatchService;
import app.porrapp.service.board.BoardStatsService;
import app.porrapp.service.board.BoardTournamentService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

/**
 * Ligas de juegos de mesa. Todo exige sesión y ser miembro, salvo el catálogo y la hoja de solo lectura de una
 * partida con su enlace, que se ven sin cuenta.
 */
@RestController
@RequestMapping("/api/board")
@RequiredArgsConstructor
public class BoardController {

    private final BoardLeagueService leagues;
    private final BoardMatchService matches;
    private final BoardStatsService stats;
    private final BoardTournamentService tournaments;

    // ---- Sin cuenta ----

    @GetMapping("/catalog")
    public List<BoardDTO.Template> catalog(@RequestParam(required = false) String q) {
        return leagues.catalog(q);
    }

    @GetMapping("/watch/{token}")
    public BoardDTO.Watch watch(@PathVariable String token) {
        return matches.watch(token);
    }

    // ---- Ligas ----

    @GetMapping
    public List<BoardDTO.Summary> mine(Principal principal) {
        return leagues.mine(principal.getName());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.League create(@Valid @RequestBody BoardDTO.CreateLeague request, Principal principal) {
        return leagues.create(principal.getName(), request);
    }

    @GetMapping("/{leagueId}")
    public BoardDTO.League overview(@PathVariable Long leagueId, Principal principal) {
        return leagues.overview(principal.getName(), leagueId);
    }

    @DeleteMapping("/{leagueId}/membership")
    public StatusResponse leave(@PathVariable Long leagueId, Principal principal) {
        leagues.leave(principal.getName(), leagueId);
        return StatusResponse.success();
    }

    // ---- Jugadores ----

    @PostMapping("/{leagueId}/players")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.League addPlayer(@PathVariable Long leagueId, @Valid @RequestBody BoardDTO.PlayerRequest request,
                                     Principal principal) {
        return leagues.addPlayer(principal.getName(), leagueId, request.name());
    }

    @PutMapping("/{leagueId}/players/{playerId}")
    public BoardDTO.League renamePlayer(@PathVariable Long leagueId, @PathVariable Long playerId,
                                        @Valid @RequestBody BoardDTO.PlayerRequest request, Principal principal) {
        return leagues.renamePlayer(principal.getName(), leagueId, playerId, request.name());
    }

    @DeleteMapping("/{leagueId}/players/{playerId}")
    public BoardDTO.League deletePlayer(@PathVariable Long leagueId, @PathVariable Long playerId, Principal principal) {
        return leagues.deletePlayer(principal.getName(), leagueId, playerId);
    }

    @PostMapping("/{leagueId}/players/{playerId}/merge")
    public BoardDTO.League mergePlayer(@PathVariable Long leagueId, @PathVariable Long playerId,
                                       @Valid @RequestBody BoardDTO.MergeRequest request, Principal principal) {
        return leagues.mergePlayer(principal.getName(), leagueId, playerId, request.intoPlayerId());
    }

    @PutMapping("/{leagueId}/me")
    public BoardDTO.League claim(@PathVariable Long leagueId, @Valid @RequestBody BoardDTO.ClaimRequest request,
                                 Principal principal) {
        return leagues.claimPlayer(principal.getName(), leagueId, request.playerId());
    }

    @GetMapping("/{leagueId}/players/{playerId}")
    public BoardDTO.PlayerProfile profile(@PathVariable Long leagueId, @PathVariable Long playerId, Principal principal) {
        return stats.profile(principal.getName(), leagueId, playerId);
    }

    // ---- Juegos ----

    @PostMapping("/{leagueId}/games")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.Game addGame(@PathVariable Long leagueId, @Valid @RequestBody BoardDTO.GameRequest request,
                                 Principal principal) {
        return leagues.addGame(principal.getName(), leagueId, request);
    }

    @PutMapping("/{leagueId}/games/{gameId}")
    public BoardDTO.League updateGame(@PathVariable Long leagueId, @PathVariable Long gameId,
                                      @Valid @RequestBody BoardDTO.GameRequest request, Principal principal) {
        return leagues.updateGame(principal.getName(), leagueId, gameId, request);
    }

    @DeleteMapping("/{leagueId}/games/{gameId}")
    public BoardDTO.League deleteGame(@PathVariable Long leagueId, @PathVariable Long gameId, Principal principal) {
        return leagues.deleteGame(principal.getName(), leagueId, gameId);
    }

    // ---- Quedadas ----

    @PostMapping("/{leagueId}/nights")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.League scheduleNight(@PathVariable Long leagueId, @Valid @RequestBody BoardDTO.NightRequest request,
                                         Principal principal) {
        return leagues.scheduleNight(principal.getName(), leagueId, request);
    }

    @PutMapping("/{leagueId}/nights/{nightId}/answer")
    public BoardDTO.League answerNight(@PathVariable Long leagueId, @PathVariable Long nightId,
                                       @Valid @RequestBody BoardDTO.AnswerRequest request, Principal principal) {
        return leagues.answerNight(principal.getName(), leagueId, nightId, request);
    }

    @DeleteMapping("/{leagueId}/nights/{nightId}")
    public BoardDTO.League deleteNight(@PathVariable Long leagueId, @PathVariable Long nightId, Principal principal) {
        return leagues.deleteNight(principal.getName(), leagueId, nightId);
    }

    @PostMapping("/{leagueId}/nights/{nightId}/close")
    public BoardDTO.League closeNight(@PathVariable Long leagueId, @PathVariable Long nightId, Principal principal) {
        return leagues.closeNight(principal.getName(), leagueId, nightId);
    }

    @PostMapping("/{leagueId}/nights/{nightId}/continue")
    public BoardDTO.League continueNight(@PathVariable Long leagueId, @PathVariable Long nightId, Principal principal) {
        return leagues.continueNight(principal.getName(), leagueId, nightId);
    }

    // ---- Partidas ----

    @PostMapping("/{leagueId}/matches")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.Match createMatch(@PathVariable Long leagueId, @Valid @RequestBody BoardDTO.NewMatch request,
                                      Principal principal) {
        return matches.create(principal.getName(), leagueId, request);
    }

    @GetMapping("/{leagueId}/matches/{matchId}")
    public BoardDTO.Match match(@PathVariable Long leagueId, @PathVariable Long matchId, Principal principal) {
        return matches.get(principal.getName(), leagueId, matchId);
    }

    @DeleteMapping("/{leagueId}/matches/{matchId}")
    public StatusResponse deleteMatch(@PathVariable Long leagueId, @PathVariable Long matchId, Principal principal) {
        matches.delete(principal.getName(), leagueId, matchId);
        return StatusResponse.success();
    }

    @PostMapping("/{leagueId}/matches/{matchId}/entries")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.Match addEntry(@PathVariable Long leagueId, @PathVariable Long matchId,
                                   @Valid @RequestBody BoardDTO.EntryRequest request, Principal principal) {
        return matches.addEntry(principal.getName(), leagueId, matchId, request);
    }

    @PutMapping("/{leagueId}/matches/{matchId}/entries/{entryId}")
    public BoardDTO.Match editEntry(@PathVariable Long leagueId, @PathVariable Long matchId, @PathVariable Long entryId,
                                    @Valid @RequestBody BoardDTO.EntryRequest request, Principal principal) {
        return matches.editEntry(principal.getName(), leagueId, matchId, entryId, request);
    }

    @DeleteMapping("/{leagueId}/matches/{matchId}/entries/{entryId}")
    public BoardDTO.Match deleteEntry(@PathVariable Long leagueId, @PathVariable Long matchId, @PathVariable Long entryId,
                                      @RequestParam(required = false) Integer version, Principal principal) {
        return matches.deleteEntry(principal.getName(), leagueId, matchId, entryId, version);
    }

    @PutMapping("/{leagueId}/matches/{matchId}/fields")
    public BoardDTO.Match setFields(@PathVariable Long leagueId, @PathVariable Long matchId,
                                    @Valid @RequestBody BoardDTO.FieldsRequest request, Principal principal) {
        return matches.setFields(principal.getName(), leagueId, matchId, request);
    }

    @PutMapping("/{leagueId}/matches/{matchId}/sides")
    public BoardDTO.Match regroup(@PathVariable Long leagueId, @PathVariable Long matchId,
                                  @Valid @RequestBody BoardDTO.SidesRequest request, Principal principal) {
        return matches.regroup(principal.getName(), leagueId, matchId, request);
    }

    @PostMapping("/{leagueId}/matches/{matchId}/finish")
    public BoardDTO.Match finish(@PathVariable Long leagueId, @PathVariable Long matchId,
                                 @RequestBody(required = false) BoardDTO.FinishRequest request, Principal principal) {
        return matches.finish(principal.getName(), leagueId, matchId, request);
    }

    @PostMapping("/{leagueId}/matches/{matchId}/reopen")
    public BoardDTO.Match reopen(@PathVariable Long leagueId, @PathVariable Long matchId, Principal principal) {
        return matches.reopen(principal.getName(), leagueId, matchId);
    }

    @PostMapping("/{leagueId}/matches/{matchId}/rematch")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.Match rematch(@PathVariable Long leagueId, @PathVariable Long matchId,
                                  @RequestBody(required = false) BoardDTO.RematchRequest request, Principal principal) {
        return matches.rematch(principal.getName(), leagueId, matchId, request == null ? null : request.clientRequestId());
    }

    // ---- Ranking e historial ----

    @GetMapping("/{leagueId}/standings")
    public BoardDTO.Standings standings(@PathVariable Long leagueId, @RequestParam(required = false) Long game,
                                        @RequestParam(required = false) String season,
                                        @RequestParam(required = false) String mode, Principal principal) {
        return stats.standings(principal.getName(), leagueId, game, season, mode);
    }

    @GetMapping("/{leagueId}/history")
    public BoardDTO.HistoryPage history(@PathVariable Long leagueId, @RequestParam(required = false) String cursor,
                                        Principal principal) {
        return stats.history(principal.getName(), leagueId, cursor);
    }

    // ---- Torneos ----

    @PostMapping("/{leagueId}/tournaments")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDTO.Tournament startTournament(@PathVariable Long leagueId,
                                               @Valid @RequestBody BoardDTO.TournamentRequest request,
                                               Principal principal) {
        return tournaments.start(principal.getName(), leagueId, request);
    }

    @GetMapping("/{leagueId}/nights/{nightId}/tournament")
    public BoardDTO.Tournament tournament(@PathVariable Long leagueId, @PathVariable Long nightId, Principal principal) {
        return tournaments.get(principal.getName(), leagueId, nightId);
    }

    @DeleteMapping("/{leagueId}/nights/{nightId}/tournament")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancelTournament(@PathVariable Long leagueId, @PathVariable Long nightId, Principal principal) {
        tournaments.cancel(principal.getName(), leagueId, nightId);
    }

    @PostMapping("/{leagueId}/nights/{nightId}/tournament/next")
    public BoardDTO.Tournament nextRound(@PathVariable Long leagueId, @PathVariable Long nightId,
                                         @RequestParam(required = false) Integer round, Principal principal) {
        return tournaments.next(principal.getName(), leagueId, nightId, round);
    }
}
