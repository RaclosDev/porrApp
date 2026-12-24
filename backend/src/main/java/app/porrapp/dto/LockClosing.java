package app.porrapp.dto;

/**
 * Lo que está abierto y un cambio de cierre cerraría en el momento.
 *
 * @param matches   partidos que se predicen uno a uno
 * @param ties      cruces del cuadro
 * @param groups    grupos de un cuadro completo
 * @param standings la clasificación de una temporada completa
 * @param reversible nada de ello tiene predicciones, así que se puede volver a abrir
 */
public record LockClosing(int matches, int ties, int groups, boolean standings, boolean reversible) {
}
