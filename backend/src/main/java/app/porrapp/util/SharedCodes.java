package app.porrapp.util;

import java.util.regex.Pattern;

/**
 * Quita de un texto que se va a registrar los códigos que van en la ruta y abren algo a quien los tenga: la
 * invitación de una liga ({@code /join/}), una partida compartida ({@code /ver/}), un torneo público ({@code /t/}) y un resumen del año
 * ({@code /resumen/}).
 */
public final class SharedCodes {

    private static final Pattern CODE = Pattern.compile(
            "(/(?:join|ver|t|resumen|recaps|marcador/unirse|groups/preview|board/watch|tournaments/public)/)[^/\\s?#\"'<>)]+");

    private SharedCodes() {
    }

    public static String redact(String text) {
        return text == null ? null : CODE.matcher(text).replaceAll("$1[código]");
    }
}
