package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.Template;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.text.Normalizer;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Catálogo de juegos preparados (board/catalog.json): cada uno con su hoja, sus reglas por defecto y sus datos
 * extra sugeridos. Se busca por nombre o alias, sin acentos ni signos.
 */
@Component
public class BoardCatalog {

    private final List<Template> templates;
    private final Map<String, Template> byKey;

    public BoardCatalog() {
        this(load());
    }

    BoardCatalog(List<Template> templates) {
        this.templates = List.copyOf(templates);
        this.byKey = templates.stream().collect(Collectors.toMap(Template::key, Function.identity()));
    }

    private static List<Template> load() {
        try (InputStream in = new ClassPathResource("board/catalog.json").getInputStream()) {
            return new ObjectMapper().readValue(in, new TypeReference<List<Template>>() { });
        } catch (IOException e) {
            throw new UncheckedIOException("No se pudo leer el catálogo de juegos", e);
        }
    }

    public List<Template> all() {
        return templates;
    }

    public Optional<Template> find(String key) {
        return key == null ? Optional.empty() : Optional.ofNullable(byKey.get(key));
    }

    /** Juegos cuyo nombre o algún alias contiene lo buscado; primero los que empiezan por ello. */
    public List<Template> search(String query, int limit) {
        String wanted = normalize(query);
        if (wanted.isEmpty()) return templates.stream().limit(limit).toList();
        return templates.stream()
                .map(template -> new Object[]{template, score(template, wanted)})
                .filter(pair -> (int) pair[1] > 0)
                .sorted(Comparator.comparingInt((Object[] pair) -> -(int) pair[1]))
                .limit(limit)
                .map(pair -> (Template) pair[0])
                .toList();
    }

    private static int score(Template template, String wanted) {
        int best = score(template.name(), wanted);
        for (String alias : template.aliases()) best = Math.max(best, score(alias, wanted) - 1);
        return best;
    }

    private static int score(String text, String wanted) {
        String value = normalize(text);
        if (value.equals(wanted)) return 4;
        if (value.startsWith(wanted)) return 3;
        if (value.contains(" " + wanted)) return 2;
        return value.contains(wanted) ? 1 : 0;
    }

    static String normalize(String text) {
        if (text == null) return "";
        String plain = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return plain.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }
}
