package app.porrapp.controller;

import app.porrapp.service.account.ProfileImageService.StoredImage;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.context.request.WebRequest;

import java.util.concurrent.TimeUnit;

/** Construye respuestas HTTP para imágenes almacenadas, con ETag y caché. */
final class ImageResponses {

    private ImageResponses() {
    }

    /**
     * La dirección lleva una clave que cambia en cada subida: lo guardado no se vuelve a comprobar. Privada,
     * porque es la foto de una persona: la guarda su navegador, no un servidor intermedio.
     */
    static ResponseEntity<byte[]> serve(StoredImage image, WebRequest request) {
        if (!image.stable()) {
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(image.contentType()))
                    .cacheControl(CacheControl.noStore())
                    .header("Content-Disposition", "inline")
                    .body(image.data());
        }
        String etag = "\"" + image.updatedAt().toEpochMilli() + "\"";
        if (request.checkNotModified(etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(etag).build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(image.contentType()))
                .cacheControl(CacheControl.maxAge(30, TimeUnit.DAYS).cachePrivate().immutable())
                .eTag(etag)
                .header("Content-Disposition", "inline")
                .body(image.data());
    }
}
