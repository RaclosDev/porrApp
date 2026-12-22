package app.porrapp.controller;

import app.porrapp.dto.PokerDTO.AddTrack;
import app.porrapp.dto.PokerDTO.MusicQueue;
import app.porrapp.dto.PokerDTO.MusicSearch;
import app.porrapp.service.league.PokerMusicService;
import app.porrapp.util.KeyedLimiter;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.time.Clock;
import java.time.Duration;

@RestController
@RequestMapping("/api/poker/{id}/music")
@RequiredArgsConstructor
public class PokerMusicController {
    /**
     * Búsquedas de una persona en un día. El cupo gratuito de YouTube da para unas cien entre toda la app: nadie
     * puede gastar más de la mitad.
     */
    static final int MAX_SEARCHES_PER_DAY = 50;

    private final PokerMusicService service;
    private final KeyedLimiter searches = new KeyedLimiter(MAX_SEARCHES_PER_DAY, Duration.ofDays(1), Clock.systemUTC());

    @GetMapping
    public MusicQueue queue(Principal principal, @PathVariable Long id) {
        return service.queue(principal.getName(), id);
    }

    @GetMapping("/search")
    public MusicSearch search(Principal principal, @PathVariable Long id, @RequestParam("q") String query) {
        if (!searches.tryRecord(principal.getName())) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Has llegado al máximo de búsquedas de hoy. Mañana puedes volver a buscar.");
        }
        return service.search(principal.getName(), id, query);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MusicQueue add(Principal principal, @PathVariable Long id, @Valid @RequestBody AddTrack request) {
        return service.add(principal.getName(), id, request);
    }

    @DeleteMapping("/{itemId}")
    public MusicQueue remove(Principal principal, @PathVariable Long id, @PathVariable Long itemId) {
        return service.remove(principal.getName(), id, itemId);
    }
}
