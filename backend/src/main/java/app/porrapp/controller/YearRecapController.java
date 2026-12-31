package app.porrapp.controller;

import app.porrapp.dto.YearRecapDTO;
import app.porrapp.service.account.YearRecapService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * El resumen del año, sin sesión: lo que autoriza es el código del enlace, que solo enseña ese resumen. La visita se
 * apunta aparte, con un POST de la página, porque los filtros de correo siguen los enlaces.
 */
@RestController
@RequestMapping("/api/recaps/{token}")
@RequiredArgsConstructor
public class YearRecapController {

    private final YearRecapService recaps;

    @GetMapping
    public ResponseEntity<YearRecapDTO> open(@PathVariable String token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(recaps.open(token));
    }

    @PostMapping("/events")
    public ResponseEntity<Void> record(@PathVariable String token,
                                       @Valid @RequestBody YearRecapDTO.EventRequest request) {
        recaps.record(token, request.event());
        return ResponseEntity.noContent().build();
    }
}
