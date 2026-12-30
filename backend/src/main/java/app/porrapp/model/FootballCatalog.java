package app.porrapp.model;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Competiciones de fútbol que se siguen, con su país y la zona en la que se buscan al crear una liga. El orden es el
 * de la lista: primero las más seguidas de cada zona.
 */
public final class FootballCatalog {

    /** Zonas del selector. Los torneos de selecciones no son de ninguna. */
    public enum Region { EUROPE, SOUTH_AMERICA, NORTH_CENTRAL_AMERICA }

    /**
     * @param country  país («México») o ámbito («Europa»); null en los torneos de selecciones
     * @param region   null en los torneos de selecciones
     * @param cup      copa: también las continentales, aunque tengan fase de liga
     * @param scorers  si el proveedor publica sus goleadores
     * @param gradual  su calendario se publica tarde o por partes: no se ofrece hasta que hay partidos
     */
    public record Entry(String country, Region region, boolean cup, boolean scorers, boolean gradual) {
    }

    private static final Map<String, Entry> ENTRIES = new LinkedHashMap<>();

    static {
        add("fifa.world", null, null, true);
        add("uefa.euro", null, null, true);

        add("esp.1", "España", Region.EUROPE, false);
        add("eng.1", "Inglaterra", Region.EUROPE, false);
        add("ita.1", "Italia", Region.EUROPE, false);
        add("ger.1", "Alemania", Region.EUROPE, false);
        add("fra.1", "Francia", Region.EUROPE, false);
        add("por.1", "Portugal", Region.EUROPE, false);
        add("ned.1", "Países Bajos", Region.EUROPE, false);
        add("esp.2", "España", Region.EUROPE, false);
        add("uefa.champions", "Europa", Region.EUROPE, true);
        add("uefa.europa", "Europa", Region.EUROPE, true);
        add("uefa.europa.conf", "Europa", Region.EUROPE, true);
        add("esp.copa_del_rey", "España", Region.EUROPE, true);

        america("arg.1", "Argentina", Region.SOUTH_AMERICA, true);
        america("bra.1", "Brasil", Region.SOUTH_AMERICA, true);
        america("col.1", "Colombia", Region.SOUTH_AMERICA, true);
        america("chi.1", "Chile", Region.SOUTH_AMERICA, true);
        america("per.1", "Perú", Region.SOUTH_AMERICA, true);
        america("ecu.1", "Ecuador", Region.SOUTH_AMERICA, true);
        america("uru.1", "Uruguay", Region.SOUTH_AMERICA, false);
        america("par.1", "Paraguay", Region.SOUTH_AMERICA, false);
        america("ven.1", "Venezuela", Region.SOUTH_AMERICA, false);
        america("bol.1", "Bolivia", Region.SOUTH_AMERICA, false);
        add("conmebol.libertadores", "Sudamérica", Region.SOUTH_AMERICA, true);
        ENTRIES.put("conmebol.sudamericana", new Entry("Sudamérica", Region.SOUTH_AMERICA, true, true, true));

        add("mex.1", "México", Region.NORTH_CENTRAL_AMERICA, false);
        add("usa.1", "Estados Unidos y Canadá", Region.NORTH_CENTRAL_AMERICA, false);
        america("crc.1", "Costa Rica", Region.NORTH_CENTRAL_AMERICA, false);
        america("gua.1", "Guatemala", Region.NORTH_CENTRAL_AMERICA, false);
        america("hon.1", "Honduras", Region.NORTH_CENTRAL_AMERICA, false);
        america("slv.1", "El Salvador", Region.NORTH_CENTRAL_AMERICA, false);
        ENTRIES.put("concacaf.champions", new Entry("Norte y Centroamérica", Region.NORTH_CENTRAL_AMERICA, true, true, true));
    }

    private FootballCatalog() {
    }

    private static void add(String externalId, String country, Region region, boolean cup) {
        ENTRIES.put(externalId, new Entry(country, region, cup, true, false));
    }

    private static void america(String externalId, String country, Region region, boolean scorers) {
        ENTRIES.put(externalId, new Entry(country, region, false, scorers, true));
    }

    /** La ficha de una competición; null si no es de fútbol o no se sigue. */
    public static Entry of(String externalId) {
        return externalId == null ? null : ENTRIES.get(externalId);
    }

    /** Su sitio en la lista; las que no son del catálogo, al final. */
    public static int position(String externalId) {
        int position = 0;
        for (String id : ENTRIES.keySet()) {
            if (id.equals(externalId)) return position;
            position++;
        }
        return position;
    }

    public static Set<String> externalIds() {
        return ENTRIES.keySet();
    }
}
