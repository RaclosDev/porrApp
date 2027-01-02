package app.porrapp.controller;

import app.porrapp.dto.CashMoveRequest;
import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LeaguePrizesResponse;
import app.porrapp.dto.StatusResponse;
import app.porrapp.service.league.LeaguePrizesService;
import app.porrapp.service.notification.WebSocketService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;

/** Calculadora de premios de una porra. La leen sus miembros; la cambia quien la administra. */
@RestController
@RequestMapping("/api/groups/{id}/prizes")
@RequiredArgsConstructor
public class LeaguePrizesController {

    private final LeaguePrizesService leaguePrizesService;
    private final WebSocketService webSocketService;

    @GetMapping
    public LeaguePrizesResponse getPrizes(@PathVariable Long id, Principal principal) {
        return leaguePrizesService.get(id, principal != null ? principal.getName() : null);
    }

    @PutMapping
    public LeaguePrizesResponse savePrizes(@PathVariable Long id, @Valid @RequestBody LeaguePrizesConfig config,
                                           @RequestParam(required = false) Long version,
                                           @RequestParam(defaultValue = "false") boolean wallet,
                                           Principal principal) {
        LeaguePrizesResponse saved = leaguePrizesService.save(id, config, version, wallet, principal.getName());
        webSocketService.notifyLeagueChanged(id);
        return saved;
    }

    @PostMapping("/moves")
    public LeaguePrizesResponse addMove(@PathVariable Long id, @Valid @RequestBody CashMoveRequest move,
                                        Principal principal) {
        LeaguePrizesResponse saved = leaguePrizesService.addMove(id, move, principal.getName());
        webSocketService.notifyLeagueChanged(id);
        return saved;
    }

    @DeleteMapping("/moves/{moveId}")
    public LeaguePrizesResponse removeMove(@PathVariable Long id, @PathVariable Long moveId, Principal principal) {
        LeaguePrizesResponse saved = leaguePrizesService.removeMove(id, moveId, principal.getName());
        webSocketService.notifyLeagueChanged(id);
        return saved;
    }

    @DeleteMapping
    public StatusResponse removePrizes(@PathVariable Long id, Principal principal) {
        leaguePrizesService.remove(id, principal.getName());
        webSocketService.notifyLeagueChanged(id);
        return StatusResponse.success();
    }
}
