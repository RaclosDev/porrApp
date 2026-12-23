package app.porrapp.controller;

import app.porrapp.dto.LeagueImageResponse;
import app.porrapp.model.League;
import app.porrapp.service.account.ProfileImageService;
import app.porrapp.service.notification.WebSocketService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.security.Principal;

/**
 * Imagen de una liga.
 * <ul>
 *   <li>GET: pública (se pide desde etiquetas &lt;img&gt;, que no envían el token). La URL lleva una versión
 *       (?v=) que cambia al sustituir la imagen, por lo que se puede cachear.</li>
 *   <li>PUT / DELETE: solo el administrador de la liga.</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/groups/{id}/image")
@RequiredArgsConstructor
public class LeagueImageController {

    private final ProfileImageService profileImageService;
    private final WebSocketService webSocketService;

    /** Imagen de la liga; solo la sirve quien conoce su clave aleatoria, que cambia en cada subida. */
    @GetMapping("/{key}")
    public ResponseEntity<byte[]> getImage(@PathVariable Long id, @PathVariable String key,
            @RequestParam(name = "s", required = false) Integer side, WebRequest request) {
        return profileImageService.getLeagueImage(id, key, side)
                .map(img -> ImageResponses.serve(img, request))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @PutMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public LeagueImageResponse uploadImage(@PathVariable Long id,
                                           @RequestParam("file") MultipartFile file,
                                           Principal principal) throws IOException {
        League league = profileImageService.saveLeagueImage(id, principal.getName(), file.getBytes());
        webSocketService.notifyLeagueChanged(id);
        return LeagueImageResponse.of(league);
    }

    @DeleteMapping
    public LeagueImageResponse deleteImage(@PathVariable Long id, Principal principal) {
        League league = profileImageService.deleteLeagueImage(id, principal.getName());
        webSocketService.notifyLeagueChanged(id);
        return LeagueImageResponse.of(league);
    }
}
