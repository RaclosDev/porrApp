package app.porrapp.util;

import app.porrapp.exception.BusinessException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Semaphore;

import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class ImageProcessorTest {

    static byte[] image(int w, int h, String format, boolean alpha) throws Exception {
        BufferedImage img = new BufferedImage(w, h, alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < w; x += 5) {
            for (int y = 0; y < h; y += 5) {
                img.setRGB(x, y, 0xFF3366CC);
            }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    @Test
    @DisplayName("Rechaza un JPEG con miles de pasadas antes de decodificarlo")
    void rejectsJpegsWithTooManyScans() throws Exception {
        byte[] normal = image(64, 64, "jpg", false);
        assertEquals(1, ImageProcessor.jpegScans(normal));

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[]{(byte) 0xFF, (byte) 0xD8});
        for (int i = 0; i < 5_000; i++) {
            out.write(new byte[]{(byte) 0xFF, (byte) 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0x12, 0x34});
        }
        out.write(new byte[]{(byte) 0xFF, (byte) 0xD9});
        byte[] bomb = out.toByteArray();

        assertTrue(ImageProcessor.jpegScans(bomb) > ImageProcessor.MAX_JPEG_SCANS);
        // Sin huecos libres: si llegara a decodificar, fallaría por esperar al semáforo, no por la validación.
        BusinessException ex = assertThrows(BusinessException.class,
                () -> ImageProcessor.process(bomb, new Semaphore(0), 1));
        assertTrue(ex.getMessage().contains("imagen"));
    }

    @Test
    @DisplayName("Reduce un PNG grande a 512 px conservando proporción y transparencia")
    void downscalesLargePng() throws Exception {
        ImageProcessor.ProcessedImage result = ImageProcessor.process(image(2000, 1000, "png", true));

        assertEquals("image/png", result.contentType());
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(result.data()));
        assertEquals(512, decoded.getWidth());
        assertEquals(256, decoded.getHeight());
        assertTrue(decoded.getColorModel().hasAlpha());
    }

    @Test
    @DisplayName("Una foto en PNG sin transparencia se guarda en JPEG; con ella, sigue en PNG")
    void opaquePhotoBecomesJpeg() throws Exception {
        BufferedImage photo = new BufferedImage(400, 400, BufferedImage.TYPE_INT_ARGB);
        java.util.Random random = new java.util.Random(1);
        for (int y = 0; y < 400; y++) {
            for (int x = 0; x < 400; x++) photo.setRGB(x, y, 0xFF000000 | random.nextInt(0x1000000));
        }
        assertEquals("image/jpeg", ImageProcessor.process(pngOf(photo)).contentType());

        photo.setRGB(10, 10, 0x00FFFFFF);
        assertEquals("image/png", ImageProcessor.process(pngOf(photo)).contentType());
    }

    @Test
    @DisplayName("Un PNG gris con transparencia conserva su tono, sin aclararse")
    void grayWithAlphaKeepsItsTone() throws Exception {
        var model = new java.awt.image.ComponentColorModel(
                java.awt.color.ColorSpace.getInstance(java.awt.color.ColorSpace.CS_GRAY), true, false,
                java.awt.Transparency.TRANSLUCENT, java.awt.image.DataBuffer.TYPE_BYTE);
        var raster = model.createCompatibleWritableRaster(60, 60);
        for (int y = 0; y < 60; y++) {
            for (int x = 0; x < 60; x++) raster.setPixel(x, y, new int[]{40, x == 0 ? 0 : 255});
        }
        byte[] stored = ImageProcessor.process(pngOf(new BufferedImage(model, raster, false, null))).data();

        int pixel = ImageIO.read(new ByteArrayInputStream(stored)).getRGB(30, 30);
        assertEquals(40, pixel & 0xFF, 1);
        assertEquals(40, pixel >> 16 & 0xFF, 1);
    }

    private static byte[] pngOf(BufferedImage image) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    @Test
    @DisplayName("Acepta JPEG y no amplía imágenes pequeñas")
    void keepsSmallJpeg() throws Exception {
        ImageProcessor.ProcessedImage result = ImageProcessor.process(image(300, 300, "jpg", false));

        assertEquals("image/jpeg", result.contentType());
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(result.data()));
        assertEquals(300, decoded.getWidth());
        assertEquals(300, decoded.getHeight());
    }

    @Test
    @DisplayName("Rechaza archivos vacíos, texto, SVG y GIF aunque lleguen con otro Content-Type")
    void rejectsNonImages() {
        assertThrows(BusinessException.class, () -> ImageProcessor.process(new byte[0]));
        assertThrows(BusinessException.class,
                () -> ImageProcessor.process("<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,
                () -> ImageProcessor.process("<svg xmlns='http://www.w3.org/2000/svg'/>".getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,
                () -> ImageProcessor.process("GIF89a....".getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    @DisplayName("Rechaza cabeceras PNG/JPEG falsas que no contienen una imagen decodificable")
    void rejectsSpoofedHeaders() {
        byte[] fakePng = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};
        byte[] fakeJpeg = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 1, 2};
        assertThrows(BusinessException.class, () -> ImageProcessor.process(fakePng));
        assertThrows(BusinessException.class, () -> ImageProcessor.process(fakeJpeg));
    }

    @Test
    @DisplayName("Rechaza archivos por encima de 3 MB")
    void rejectsOversizedUpload() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> ImageProcessor.process(new byte[ImageProcessor.MAX_UPLOAD_BYTES + 1]));
        assertTrue(ex.getMessage().contains("3 MB"));
    }

    @Test
    @DisplayName("Rechaza imágenes con demasiados píxeles antes de decodificarlas")
    void rejectsPixelBomb() throws Exception {
        byte[] bomb = image(6000, 6000, "png", false); // ~36 MP, pesa muy poco comprimido
        assertTrue(bomb.length < ImageProcessor.MAX_UPLOAD_BYTES);
        assertThrows(BusinessException.class, () -> ImageProcessor.process(bomb));
    }

    @Test
    @DisplayName("Descarta datos añadidos tras la imagen (polyglots)")
    void stripsTrailingData() throws Exception {
        byte[] png = image(50, 50, "png", false);
        byte[] trailer = "<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8);
        byte[] polyglot = new byte[png.length + trailer.length];
        System.arraycopy(png, 0, polyglot, 0, png.length);
        System.arraycopy(trailer, 0, polyglot, png.length, trailer.length);

        ImageProcessor.ProcessedImage result = ImageProcessor.process(polyglot);

        assertFalse(new String(result.data(), StandardCharsets.ISO_8859_1).contains("<script>"));
    }

    @Test
    @DisplayName("El máximo es de unos 6 MP; por debajo se decodifica submuestreada y se reduce a 512 px")
    void enforcesSixMegapixelsAndSubsamples() throws Exception {
        assertThrows(BusinessException.class, () -> ImageProcessor.process(image(3000, 2400, "png", false)));

        assertEquals(2, ImageProcessor.subsampling(2400, 2400));
        assertEquals(1, ImageProcessor.subsampling(1000, 500));
        ImageProcessor.ProcessedImage result = ImageProcessor.process(image(2400, 2400, "jpg", false));
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(result.data()));
        assertEquals(512, decoded.getWidth());
        assertEquals(512, decoded.getHeight());
    }

    @Test
    @DisplayName("Si ya hay demasiadas imágenes procesándose responde 503 y siempre libera su hueco")
    void limitsConcurrentDecodes() throws Exception {
        byte[] png = image(50, 50, "png", false);

        ResponseStatusException busy = assertThrows(ResponseStatusException.class,
                () -> ImageProcessor.process(png, new Semaphore(0), 10));
        assertEquals(503, busy.getStatusCode().value());

        Semaphore slots = new Semaphore(1);
        ImageProcessor.process(png, slots, 10);
        byte[] fakePng = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};
        assertThrows(BusinessException.class, () -> ImageProcessor.process(fakePng, slots, 10));
        assertEquals(1, slots.availablePermits());
    }
}
