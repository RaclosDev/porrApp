package app.porrapp.service.league;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageIO;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.FontFormatException;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.time.Duration;
import java.util.Locale;
import java.util.function.Supplier;

/** Dibuja la tarjeta PNG de una invitación (Open Graph, WhatsApp) y guarda las ya dibujadas. */
@Component
public class InvitationImageRenderer {

    public static final int WIDTH = 1200;
    public static final int HEIGHT = 630;

    // Colores de la portada (foundation.css, tema claro).
    private static final Color PAPER = new Color(244, 243, 240);
    private static final Color INK = new Color(17, 24, 39);
    private static final Color MUTED = new Color(63, 70, 82);
    private static final Font POSTER = loadFont("fonts/anton/Anton-Regular.ttf");
    private static final int PHOTO_X = 112;
    private static final int PHOTO_Y = 176;
    private static final int PHOTO_SIZE = 238;
    private static final String GENERIC_KEY = "generic";
    private static final Card GENERIC_CARD = new Card("Invitación a una porra", "Fútbol", "Cuadro completo");

    /** Lo que se escribe en la tarjeta. */
    public record Card(String name, String competition, String format, String initialsOf) {
        /** Sin foto, las iniciales salen del propio título. */
        public Card(String name, String competition, String format) {
            this(name, competition, format, name);
        }
    }

    /** Imágenes ya dibujadas; una liga ocupa unos 100 KB. */
    private final Cache<String, byte[]> rendered = Caffeine.newBuilder()
            .maximumSize(200)
            .expireAfterAccess(Duration.ofHours(6))
            .build();

    private final String host;

    public InvitationImageRenderer(@Value("${app.public-base-url:https://porrapp.app}") String baseUrl) {
        this.host = URI.create(baseUrl).getHost();
    }

    /** La tarjeta común de los códigos que no existen. */
    public byte[] generic() {
        return rendered.get(GENERIC_KEY, key -> draw(GENERIC_CARD, null));
    }

    /**
     * La tarjeta de una liga. Dibujarla cuesta CPU: se reutiliza mientras no cambie {@code cacheKey},
     * y la foto solo se carga si hay que dibujarla.
     */
    public byte[] render(String cacheKey, Card card, Supplier<byte[]> leaguePhoto) {
        return rendered.get(cacheKey, key -> draw(card, leaguePhoto.get()));
    }

    private byte[] draw(Card card, byte[] leagueImage) {
        // ARGB conserva la transparencia del lienzo y de logotipos PNG con fondo transparente.
        BufferedImage image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_ARGB);
        Graphics2D graphics = image.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            graphics.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            graphics.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);

            // Mismo papel, tinta y sombra dura que la portada de la web.
            graphics.setColor(PAPER);
            graphics.fillRect(0, 0, WIDTH, HEIGHT);

            graphics.setColor(INK);
            graphics.setFont(POSTER.deriveFont(34f));
            graphics.drawString("PORRAPP.", 72, 92);

            int cardX = 72;
            int cardY = 136;
            int cardWidth = 1048;
            int cardHeight = 318;
            graphics.setColor(INK);
            graphics.fillRoundRect(cardX + 8, cardY + 10, cardWidth, cardHeight, 8, 8);
            graphics.setColor(Color.WHITE);
            graphics.fillRoundRect(cardX, cardY, cardWidth, cardHeight, 8, 8);
            graphics.setColor(INK);
            graphics.setStroke(new BasicStroke(3));
            graphics.drawRoundRect(cardX, cardY, cardWidth, cardHeight, 8, 8);

            if (!drawLeaguePhoto(graphics, leagueImage)) {
                drawInitials(graphics, card.initialsOf());
            }

            int textX = PHOTO_X + PHOTO_SIZE + 44;
            int textWidth = cardX + cardWidth - 40 - textX;
            graphics.setColor(INK);
            graphics.setFont(POSTER.deriveFont(68f));
            drawFittedText(graphics, card.name().toUpperCase(Locale.ROOT), textX, 248, textWidth, 68);
            graphics.setColor(MUTED);
            graphics.setFont(POSTER.deriveFont(32f));
            drawFittedText(graphics, card.competition().toUpperCase(Locale.ROOT), textX, 304, textWidth, 32);
            drawLabel(graphics, card.format().toUpperCase(Locale.ROOT), textX, 338, textWidth);

            graphics.setColor(INK);
            graphics.setFont(POSTER.deriveFont(44f));
            graphics.drawString("TE HAN INVITADO A JUGAR.", 72, 548);
            graphics.setFont(POSTER.deriveFont(30f));
            String domain = host.toUpperCase(Locale.ROOT);
            int domainWidth = graphics.getFontMetrics().stringWidth(domain);
            graphics.drawString(domain, 1128 - domainWidth, 546);
        } finally {
            graphics.dispose();
        }

        try (ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            ImageIO.write(image, "png", output);
            return output.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private boolean drawLeaguePhoto(Graphics2D graphics, byte[] imageData) {
        if (imageData == null || imageData.length == 0) {
            return false;
        }
        try (ByteArrayInputStream input = new ByteArrayInputStream(imageData)) {
            BufferedImage photo = ImageIO.read(input);
            if (photo == null) {
                return false;
            }

            int x = PHOTO_X;
            int y = PHOTO_Y;
            int size = PHOTO_SIZE;
            double scale = Math.max((double) size / photo.getWidth(), (double) size / photo.getHeight());
            int width = (int) Math.round(photo.getWidth() * scale);
            int height = (int) Math.round(photo.getHeight() * scale);
            int cropX = (width - size) / 2;
            int cropY = (height - size) / 2;

            BufferedImage square = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
            Graphics2D photoGraphics = square.createGraphics();
            try {
                photoGraphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION,
                        RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                photoGraphics.drawImage(photo, -cropX, -cropY, width, height, null);
            } finally {
                photoGraphics.dispose();
            }

            graphics.setClip(new RoundRectangle2D.Float(x, y, size, size, 6, 6));
            graphics.drawImage(square, x, y, null);
            graphics.setClip(null);
            graphics.setColor(INK);
            graphics.setStroke(new BasicStroke(3));
            graphics.drawRoundRect(x, y, size, size, 6, 6);
            return true;
        } catch (IOException | RuntimeException exception) {
            // Si la foto no está disponible, conservar la tarjeta con el nombre de la liga.
            return false;
        }
    }

    static Font loadFont(String path) {
        try (var stream = new ClassPathResource(path).getInputStream()) {
            return Font.createFont(Font.TRUETYPE_FONT, stream);
        } catch (IOException | FontFormatException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,
                    "No se pudo generar la imagen de invitación.", exception);
        }
    }

    /** Etiqueta del formato, como los botones oscuros de la web. */
    private void drawLabel(Graphics2D graphics, String text, int x, int y, int maxWidth) {
        graphics.setFont(POSTER.deriveFont(28f));
        int width = Math.min(graphics.getFontMetrics().stringWidth(text) + 40, maxWidth);
        graphics.setColor(INK);
        graphics.fillRoundRect(x, y, width, 54, 8, 8);
        graphics.setColor(Color.WHITE);
        drawFittedText(graphics, text, x + 20, y + 39, width - 40, 28);
    }

    /** Sin foto de la liga: sus iniciales en blanco sobre tinta. */
    private void drawInitials(Graphics2D graphics, String name) {
        graphics.setColor(INK);
        graphics.fillRoundRect(PHOTO_X, PHOTO_Y, PHOTO_SIZE, PHOTO_SIZE, 6, 6);
        String initials = initials(name);
        graphics.setColor(Color.WHITE);
        graphics.setFont(POSTER.deriveFont(initials.length() > 1 ? 104f : 128f));
        var metrics = graphics.getFontMetrics();
        int textX = PHOTO_X + (PHOTO_SIZE - metrics.stringWidth(initials)) / 2;
        int textY = PHOTO_Y + (PHOTO_SIZE - metrics.getAscent() - metrics.getDescent()) / 2 + metrics.getAscent();
        graphics.drawString(initials, textX, textY);
    }

    /** Primera letra de las dos primeras palabras: «Los del bar» → «LD». */
    static String initials(String name) {
        StringBuilder initials = new StringBuilder();
        for (String word : name.trim().split("\s+")) {
            word.codePoints().filter(Character::isLetterOrDigit).findFirst()
                    .ifPresent(letter -> initials.appendCodePoint(Character.toUpperCase(letter)));
            if (initials.codePointCount(0, initials.length()) == 2) {
                break;
            }
        }
        return initials.isEmpty() ? "P" : initials.toString();
    }

    private void drawFittedText(Graphics2D graphics, String value, int x, int y, int maxWidth, int initialSize) {
        int size = initialSize;
        Font baseFont = graphics.getFont();
        Font font = baseFont.deriveFont((float) size);
        graphics.setFont(font);
        while (graphics.getFontMetrics().stringWidth(value) > maxWidth && size > 30) {
            size -= 2;
            font = baseFont.deriveFont((float) size);
            graphics.setFont(font);
        }
        String fitted = value;
        while (graphics.getFontMetrics().stringWidth(fitted) > maxWidth && fitted.length() > 4) {
            fitted = fitted.substring(0, fitted.length() - 2) + "…";
        }
        graphics.drawString(fitted, x, y);
    }
}
