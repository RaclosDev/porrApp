package app.porrapp.dto;

/**
 * Lo que la SPA necesita para ofrecer los avisos push.
 *
 * @param publicKey           clave pública VAPID en base64url; null si el servidor no tiene avisos configurados
 * @param remindersEnabled    si el usuario quiere recordatorios de predicciones pendientes
 * @param memberJoinedEnabled si el usuario quiere saber cuándo se une alguien a sus ligas
 * @param matchdayFinishedEnabled si el usuario quiere saber cuándo termina una jornada de sus ligas
 * @param pokerEnabled        si el usuario quiere los avisos de sus ligas de póker
 * @param boardGamesEnabled   si el usuario quiere los avisos de sus ligas de juegos de mesa
 * @param nativePush          si el servidor puede enviar avisos a la app de Android por FCM
 */
public record PushConfigResponse(String publicKey, boolean remindersEnabled, boolean memberJoinedEnabled,
                                 boolean matchdayFinishedEnabled, boolean pokerEnabled,
                                 boolean boardGamesEnabled, boolean nativePush) {
}
