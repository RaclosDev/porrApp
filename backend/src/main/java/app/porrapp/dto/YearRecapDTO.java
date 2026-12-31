package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Resumen del año de una persona, como lo pinta la página. */
public record YearRecapDTO(int year, long userId, String name, Map<Long, Person> people,
                           Map<Long, String> leagues, List<Card> cards) {

    /** Quien sale en una tarjeta, con su nombre y su foto de ahora. */
    public record Person(String name, String avatarUrl) {
    }

    /**
     * Una tarjeta. Todo es opcional menos el color: se pinta lo que traiga, en este orden.
     *
     * @param tone      color: paper, red, blue, green, gold o ink
     * @param label     liga de la que habla
     * @param league    id de esa liga, para poner su foto junto al nombre
     * @param faces     ids de las personas cuya foto sale
     * @param pics      escudos, banderas o jugadores de los que habla (direcciones de imagen)
     * @param flags     banderas del marcador de {@code big} (código de país)
     * @param kicker    línea pequeña sobre el título
     * @param big       dato en grande
     * @param title     titular
     * @param text      frases sueltas
     * @param rows      filas de dato y valor
     * @param aside     contrapunto del dato grande («0 de 7», «con el Espanyol»)
     * @param medals    títulos del Hall of Fame del póker
     * @param shareable la que se comparte como imagen
     * @param action    botón de la última tarjeta
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Card(String tone, String label, Long league, List<Long> faces, List<String> pics, List<String> flags, String kicker,
                       String big, String title, List<String> text, List<Row> rows, Aside aside, List<Medal> medals,
                       Boolean shareable, Action action) {
    }

    /**
     * Una fila.
     *
     * @param flag    bandera delante del texto (código de país)
     * @param icon    imagen delante del texto
     * @param iconEnd imagen detrás del texto: el segundo equipo de un partido
     * @param face    id de la persona cuya foto sale delante
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Row(String label, String value, String flag, String icon, String iconEnd, Long face,
                      Boolean highlight) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Aside(String big, String title, String icon) {
    }

    public record Medal(String id, String name, String text) {
    }

    public record Action(String label, String path) {
    }

    /** Lo que apunta la página cuando la persona la usa. */
    public enum Event { OPENED, FINISHED, SHARED }

    public record EventRequest(@jakarta.validation.constraints.NotNull Event event) {
    }

    /** Quién lo ha visto, para el panel de gestión. */
    public record AdminRow(long userId, String name, int year, String token, Instant sentAt, Instant firstOpenedAt,
                           Instant lastOpenedAt, int openCount, Instant finishedAt, Instant sharedAt) {
    }
}
