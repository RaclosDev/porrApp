package app.porrapp.dto;

/**
 * Predicción de un Gran Premio: podio y pole obligatorios, vuelta rápida opcional.
 *
 * @param chosenAt cuándo se eligió (milisegundos, hora del servidor), si se envía más tarde; null si es de ahora
 */
public record GrandPrixPickRequest(Long first, Long second, Long third, Long pole, Long fastestLap, Long chosenAt) {
    public GrandPrixPickRequest(Long first, Long second, Long third, Long pole, Long fastestLap) {
        this(first, second, third, pole, fastestLap, null);
    }
}
