package app.porrapp.util;

import app.porrapp.exception.BusinessException;

import java.security.SecureRandom;
import java.util.function.Predicate;

/**
 * Códigos de invitación de liga: 10 caracteres de un alfabeto base32 sin I, O, 0 ni 1 (50 bits),
 * generados con {@link SecureRandom}. Los códigos antiguos de 6 caracteres siguen siendo válidos:
 * la búsqueda es por igualdad y no depende del formato.
 */
public final class JoinCodeGenerator {

    static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    public static final int LENGTH = 10;

    private static final SecureRandom RANDOM = new SecureRandom();

    private JoinCodeGenerator() {
    }

    private static final int MAX_ATTEMPTS = 10;

    /**
     * Un código que no use ya otra liga. Tras {@value #MAX_ATTEMPTS} choques seguidos (casi imposible con
     * 50 bits) responde con un conflicto que el cliente puede reintentar, no con un error 500.
     */
    public static String unique(Predicate<String> taken) {
        return unique(LENGTH, taken, "No se pudo generar el código de invitación, inténtalo de nuevo");
    }

    /** Como {@link #unique(Predicate)}, con la longitud y el aviso de agotamiento de quien lo pide. */
    public static String unique(int length, Predicate<String> taken, String exhausted) {
        for (int attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            String code = next(length);
            if (!taken.test(code)) return code;
        }
        throw BusinessException.conflict(exhausted);
    }

    public static String next() {
        return next(LENGTH);
    }

    public static String next(int length) {
        char[] code = new char[length];
        for (int i = 0; i < length; i++) {
            code[i] = ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length()));
        }
        return new String(code);
    }
}
