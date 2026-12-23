package app.porrapp.util;

import app.porrapp.exception.BusinessException;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.color.ColorSpace;
import java.awt.image.BufferedImage;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Validación y normalización de imágenes subidas por los usuarios (logos de liga y fotos de perfil).
 *
 * <p>No se confía ni en el nombre del archivo ni en el Content-Type declarado por el cliente:
 * se comprueba la firma real del archivo (JPEG o PNG), se leen las dimensiones antes de decodificar
 * (protección frente a "decompression bombs"), se decodifica de verdad y se vuelve a codificar.
 * Al re-codificar se descartan metadatos (EXIF, GPS) y cualquier contenido añadido tras la imagen.
 */
public final class ImageProcessor {

    /** Tamaño máximo del archivo subido. */
    public static final int MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
    /** Máximo de píxeles de la imagen original (~6 MP: una foto de móvil reducida o un logo). */
    public static final long MAX_SOURCE_PIXELS = 6_000_000L;
    /** Lado máximo de la imagen guardada. */
    public static final int MAX_OUTPUT_DIMENSION = 512;
    /**
     * Máximo de pasadas (SOS) de un JPEG. Uno progresivo normal trae unas 10; cada pasada obliga a
     * recorrer la imagen entera, así que miles de ellas en 3 MB bloquearían un hueco de decodificación.
     */
    static final int MAX_JPEG_SCANS = 32;

    private static final float JPEG_QUALITY = 0.85f;
    /** Un PNG sin transparencia que pasa a JPEG: algo más de calidad, para que un logo no saque halos. */
    private static final float CONVERTED_JPEG_QUALITY = 0.92f;

    /**
     * Decodificar ocupa varios MB por imagen: como mucho dos a la vez, para que muchas subidas
     * simultáneas no agoten la memoria del contenedor.
     */
    private static final Semaphore DECODE_SLOTS = new Semaphore(2);
    private static final long DECODE_WAIT_MILLIS = 5_000;

    static {
        ImageIO.setUseCache(false);
    }

    private ImageProcessor() {
    }

    /** Resultado de procesar una imagen: bytes normalizados y su tipo MIME. */
    public record ProcessedImage(byte[] data, String contentType) {
    }

    /**
     * Valida y normaliza la imagen.
     *
     * @throws BusinessException con un mensaje apto para mostrar al usuario si no es válida.
     */
    public static ProcessedImage process(byte[] raw) {
        return process(raw, DECODE_SLOTS, DECODE_WAIT_MILLIS);
    }

    static ProcessedImage process(byte[] raw, Semaphore slots, long waitMillis) {
        if (raw == null || raw.length == 0) {
            throw BusinessException.badRequest("El archivo está vacío.");
        }
        if (raw.length > MAX_UPLOAD_BYTES) {
            throw BusinessException.badRequest("La imagen supera el tamaño máximo de 3 MB.");
        }

        String format = detectFormat(raw);
        if (format == null) {
            throw BusinessException.badRequest("Formato no admitido. Usa una imagen JPG o PNG.");
        }
        if ("jpeg".equals(format) && jpegScans(raw) > MAX_JPEG_SCANS) {
            throw invalid();
        }

        acquire(slots, waitMillis);
        try {
            BufferedImage source = decode(raw, format);
            return encode(scaleDown(source, format, MAX_OUTPUT_DIMENSION), format);
        } finally {
            slots.release();
        }
    }

    /**
     * Versión pequeña de una imagen ya guardada (normalizada por {@link #process}). No espera turno:
     * quien la pide limita cuántas se hacen a la vez.
     */
    static ProcessedImage thumbnail(byte[] stored, int side) {
        String format = detectFormat(stored);
        if (format == null) {
            throw invalid();
        }
        return encode(scaleDown(decode(stored, format), format, side), format);
    }

    private static void acquire(Semaphore slots, long waitMillis) {
        boolean acquired;
        try {
            acquired = slots.tryAcquire(waitMillis, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            acquired = false;
        }
        if (!acquired) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Hay muchas imágenes subiéndose a la vez. Inténtalo de nuevo en unos segundos.");
        }
    }

    /**
     * Factor de submuestreo al decodificar: lee una de cada {@code n} filas y columnas mientras
     * quede al menos el doble del lado final, así no se decodifica a tamaño completo para tirarlo.
     */
    static int subsampling(int width, int height) {
        return Math.max(1, Math.max(width, height) / (2 * MAX_OUTPUT_DIMENSION));
    }

    /** Detecta el formato por su firma ("png", "jpeg") o devuelve null si no es ninguno de los admitidos. */
    static String detectFormat(byte[] raw) {
        if (raw.length >= 8
                && (raw[0] & 0xFF) == 0x89 && raw[1] == 'P' && raw[2] == 'N' && raw[3] == 'G'
                && raw[4] == 0x0D && raw[5] == 0x0A && raw[6] == 0x1A && raw[7] == 0x0A) {
            return "png";
        }
        if (raw.length >= 3
                && (raw[0] & 0xFF) == 0xFF && (raw[1] & 0xFF) == 0xD8 && (raw[2] & 0xFF) == 0xFF) {
            return "jpeg";
        }
        return null;
    }

    /**
     * Cuenta las pasadas (marcadores SOS) recorriendo los segmentos del JPEG, sin decodificarlo.
     * Para en cuanto pasa del máximo; si el archivo está mal formado, lo rechazará el decodificador.
     */
    static int jpegScans(byte[] raw) {
        int scans = 0;
        int i = 2;
        while (i + 1 < raw.length) {
            if ((raw[i] & 0xFF) != 0xFF) return scans;
            int marker = raw[i + 1] & 0xFF;
            if (marker == 0xFF) { i++; continue; }
            if (marker == 0xD9) return scans;
            if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
            if (i + 3 >= raw.length) return scans;
            int length = ((raw[i + 2] & 0xFF) << 8) | (raw[i + 3] & 0xFF);
            i += 2 + length;
            if (marker != 0xDA) continue;
            if (++scans > MAX_JPEG_SCANS) return scans;
            // Datos comprimidos de la pasada: un 0xFF solo va seguido de 0x00 (relleno) o de un RSTn.
            while (i + 1 < raw.length) {
                int next = raw[i + 1] & 0xFF;
                if ((raw[i] & 0xFF) == 0xFF && next != 0x00 && (next < 0xD0 || next > 0xD7)) break;
                i++;
            }
        }
        return scans;
    }

    private static BufferedImage decode(byte[] raw, String format) {
        ImageReader reader = null;
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(raw))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                throw invalid();
            }
            reader = readers.next();
            if (!reader.getFormatName().equalsIgnoreCase(format)) {
                throw invalid();
            }
            reader.setInput(in, true, true);

            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if (width <= 0 || height <= 0 || (long) width * height > MAX_SOURCE_PIXELS) {
                throw BusinessException.badRequest("La imagen es demasiado grande (máximo 6 megapíxeles).");
            }

            ImageReadParam param = reader.getDefaultReadParam();
            int step = subsampling(width, height);
            param.setSourceSubsampling(step, step, 0, 0);
            BufferedImage image = reader.read(0, param);
            if (image == null) {
                throw invalid();
            }
            return withoutLinearGray(image);
        } catch (IOException | RuntimeException e) {
            if (e instanceof BusinessException businessException) {
                throw businessException;
            }
            throw invalid();
        } finally {
            if (reader != null) {
                reader.dispose();
            }
        }
    }

    /**
     * Java trata el gris con transparencia (y el de 16 bits) como luz lineal y al pasarlo a color lo aclara:
     * un 40 sale como 110. Aquí el valor se copia tal cual a los tres canales.
     */
    private static BufferedImage withoutLinearGray(BufferedImage image) {
        if (image.getType() != BufferedImage.TYPE_CUSTOM && image.getType() != BufferedImage.TYPE_USHORT_GRAY
                || image.getColorModel().getColorSpace().getType() != ColorSpace.TYPE_GRAY) {
            return image;
        }
        Raster raster = image.getRaster();
        boolean alpha = image.getColorModel().hasAlpha();
        int shift = Math.max(0, raster.getSampleModel().getSampleSize(0) - 8);
        BufferedImage out = new BufferedImage(image.getWidth(), image.getHeight(),
                alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < image.getHeight(); y++) {
            for (int x = 0; x < image.getWidth(); x++) {
                int gray = raster.getSample(x, y, 0) >> shift;
                int opacity = alpha ? raster.getSample(x, y, 1) >> shift : 0xFF;
                out.setRGB(x, y, opacity << 24 | gray << 16 | gray << 8 | gray);
            }
        }
        return out;
    }

    private static BufferedImage scaleDown(BufferedImage source, String format, int maxSide) {
        // Por mitades: reducir de golpe a menos de la mitad deja los bordes dentados.
        while (Math.max(source.getWidth(), source.getHeight()) > maxSide * 2) {
            source = resize(source, format, Math.max(source.getWidth(), source.getHeight()) / 2);
        }
        return resize(source, format, maxSide);
    }

    private static BufferedImage resize(BufferedImage source, String format, int maxSide) {
        int w = source.getWidth();
        int h = source.getHeight();
        double ratio = Math.min(1.0, (double) maxSide / Math.max(w, h));
        int targetW = Math.max(1, (int) Math.round(w * ratio));
        int targetH = Math.max(1, (int) Math.round(h * ratio));

        boolean keepAlpha = "png".equals(format) && source.getColorModel().hasAlpha();
        BufferedImage out = new BufferedImage(targetW, targetH,
                keepAlpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            if (!keepAlpha) {
                g.setColor(Color.WHITE);
                g.fillRect(0, 0, targetW, targetH);
            }
            g.drawImage(source, 0, 0, targetW, targetH, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static ProcessedImage encode(BufferedImage image, String format) {
        try {
            if (!"png".equals(format)) {
                return new ProcessedImage(jpeg(image, JPEG_QUALITY), "image/jpeg");
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (!ImageIO.write(image, "png", bytes)) {
                throw invalid();
            }
            // Una foto en PNG pesa unas veinte veces más que en JPEG. Con transparencia, o si apenas se
            // gana (un logo de colores planos), se queda en PNG.
            if (isOpaque(image)) {
                byte[] jpeg = jpeg(withoutAlpha(image), CONVERTED_JPEG_QUALITY);
                if (jpeg.length * 2 < bytes.size()) {
                    return new ProcessedImage(jpeg, "image/jpeg");
                }
            }
            return new ProcessedImage(bytes.toByteArray(), "image/png");
        } catch (IOException e) {
            throw invalid();
        }
    }

    /** Ningún píxel es transparente, tenga o no canal alfa. */
    private static boolean isOpaque(BufferedImage image) {
        if (!image.getColorModel().hasAlpha()) return true;
        int[] row = new int[image.getWidth()];
        for (int y = 0; y < image.getHeight(); y++) {
            image.getRGB(0, y, row.length, 1, row, 0, row.length);
            for (int pixel : row) {
                if (pixel >>> 24 != 0xFF) return false;
            }
        }
        return true;
    }

    private static BufferedImage withoutAlpha(BufferedImage image) {
        if (image.getType() == BufferedImage.TYPE_INT_RGB) return image;
        BufferedImage out = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.drawImage(image, 0, 0, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static byte[] jpeg(BufferedImage image, float quality) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        if (!writers.hasNext()) {
            throw invalid();
        }
        ImageWriter writer = writers.next();
        try (MemoryCacheImageOutputStream out = new MemoryCacheImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(quality);
            writer.setOutput(out);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static BusinessException invalid() {
        return BusinessException.badRequest("La imagen no es válida o está dañada. Prueba con otra JPG o PNG.");
    }
}
