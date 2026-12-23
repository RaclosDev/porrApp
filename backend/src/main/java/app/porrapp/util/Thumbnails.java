package app.porrapp.util;

import app.porrapp.util.ImageProcessor.ProcessedImage;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * Versiones pequeñas de las fotos de perfil y de liga: se hacen la primera vez que se piden y se guardan en
 * memoria. Quien las pide ya ha comprobado la clave de la imagen: aquí no se decide quién puede verla.
 */
@Component
@Slf4j
public class Thumbnails {

    /** Lados admitidos: una cara en una lista (48 px a 3x) y una ficha (128 px a 3x). */
    private static final Set<Integer> SIDES = Set.of(144, 384);
    private static final long MAX_CACHE_BYTES = 12L * 1024 * 1024;
    private static final long WAIT_MILLIS = 2_000;

    /** La clave de la imagen cambia en cada subida, así que una foto sustituida nunca sale de la caché. */
    private record Key(String owner, String imageKey, int side) {
    }

    private final Cache<Key, ProcessedImage> cache = Caffeine.newBuilder()
            .maximumWeight(MAX_CACHE_BYTES)
            .weigher((Key key, ProcessedImage image) -> image.data().length)
            .build();
    /** Aparte del turno de las subidas: ver fotos no debe impedir subir una. */
    private final Semaphore slots;

    public Thumbnails() {
        this(new Semaphore(2));
    }

    Thumbnails(Semaphore slots) {
        this.slots = slots;
    }

    public static boolean supports(Integer side) {
        return side != null && SIDES.contains(side);
    }

    /** La versión pequeña, o vacío si no se ha podido hacer ahora: entonces se sirve la original. */
    public Optional<ProcessedImage> of(String owner, String imageKey, int side, Supplier<byte[]> original) {
        Key key = new Key(owner, imageKey, side);
        ProcessedImage cached = cache.getIfPresent(key);
        if (cached != null) return Optional.of(cached);
        boolean acquired = false;
        try {
            acquired = slots.tryAcquire(WAIT_MILLIS, TimeUnit.MILLISECONDS);
            if (!acquired) return Optional.empty();
            return Optional.ofNullable(cache.get(key, k -> {
                byte[] data = original.get();
                return data == null ? null : ImageProcessor.thumbnail(data, side);
            }));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (RuntimeException e) {
            log.warn("No se ha podido reducir una imagen: {}", e.getMessage());
            return Optional.empty();
        } finally {
            if (acquired) slots.release();
        }
    }
}
