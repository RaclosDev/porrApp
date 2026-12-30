package app.porrapp.controller;

import app.porrapp.dto.MatchSelectionDTO;
import app.porrapp.dto.MatchSelectionRequest;
import app.porrapp.service.notification.WebSocketService;
import app.porrapp.service.prediction.MatchSelectionService;
import app.porrapp.service.sync.OnDemandCompetitionImport;
import app.porrapp.util.AppTime;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;

/** Partidos que entran en una liga por jornadas sobre una o varias competiciones oficiales. */
@RestController
@RequiredArgsConstructor
public class MatchSelectionController {
    private final MatchSelectionService service;
    private final OnDemandCompetitionImport onDemandImport;
    private final WebSocketService webSocketService;

    /** Selección actual con todo el calendario de la competición (solo el administrador). */
    @GetMapping("/api/groups/{leagueId}/competition/match-selection")
    public MatchSelectionDTO selection(@PathVariable Long leagueId, Principal principal) {
        return service.view(leagueId, principal.getName());
    }

    @PutMapping("/api/groups/{leagueId}/competition/match-selection")
    public MatchSelectionDTO update(@PathVariable Long leagueId, @Valid @RequestBody MatchSelectionRequest request,
                                   Principal principal) {
        MatchSelectionDTO selection = service.update(leagueId, principal.getName(), request);
        // Quien tenga la jornada abierta ve entrar y salir los partidos sin recargar.
        webSocketService.notifyLeagueChanged(leagueId);
        return selection;
    }

    /**
     * Calendario de varias competiciones oficiales (la principal primero) para elegir partidos sueltos
     * de todas al crear una liga. Una competición sin ningún partido se carga en el momento de ESPN: sale
     * con {@code importing} hasta que llegan, o con {@code importError}.
     */
    @GetMapping("/api/competitions/selectable-matches")
    public MatchSelectionDTO selectableFrom(@RequestParam("ids") List<Long> competitionIds,
                                            @RequestParam(required = false) String timeZone) {
        return onDemandImport.withImports(service.competitionCalendar(competitionIds, AppTime.zone(timeZone)));
    }

    /** Calendario de una competición oficial para elegir partidos al crear una liga (igual que el anterior). */
    @GetMapping("/api/competitions/{competitionId}/selectable-matches")
    public MatchSelectionDTO selectable(@PathVariable Long competitionId) {
        return onDemandImport.withImports(service.competitionCalendar(competitionId));
    }
}
