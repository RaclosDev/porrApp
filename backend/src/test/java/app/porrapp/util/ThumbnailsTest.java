package app.porrapp.util;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class ThumbnailsTest {

    private static byte[] photo() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(512, 512, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return out.toByteArray();
    }

    @Test
    @DisplayName("Reduce una vez y después la sirve de memoria; otra clave es otra foto")
    void reducesOncePerKey() throws Exception {
        byte[] original = photo();
        AtomicInteger reads = new AtomicInteger();
        Thumbnails thumbnails = new Thumbnails();

        for (int i = 0; i < 3; i++) {
            byte[] small = thumbnails.of("usuario-1", "k1", 144, () -> {
                reads.incrementAndGet();
                return original;
            }).orElseThrow().data();
            assertEquals(144, ImageIO.read(new ByteArrayInputStream(small)).getWidth());
        }
        assertEquals(1, reads.get());

        thumbnails.of("usuario-1", "k2", 144, () -> {
            reads.incrementAndGet();
            return original;
        });
        assertEquals(2, reads.get());
    }

    @Test
    @DisplayName("Con el servidor ocupado o una imagen ilegible no hay versión pequeña, y no falla")
    void fallsBackInsteadOfFailing() throws Exception {
        byte[] original = photo();
        assertTrue(new Thumbnails(new Semaphore(0)).of("usuario-1", "k", 144, () -> original).isEmpty());
        assertTrue(new Thumbnails().of("usuario-1", "k", 144, () -> new byte[]{1, 2}).isEmpty());
        assertTrue(new Thumbnails().of("usuario-1", "k", 144, () -> null).isEmpty());
    }

    @Test
    @DisplayName("Solo dos tamaños: no se puede pedir uno a medida")
    void onlyKnownSides() {
        assertTrue(Thumbnails.supports(144));
        assertTrue(Thumbnails.supports(384));
        assertFalse(Thumbnails.supports(145));
        assertFalse(Thumbnails.supports(null));
    }
}
