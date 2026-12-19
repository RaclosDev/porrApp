package app.porrapp.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.web.filter.ShallowEtagHeaderFilter;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * Configuración web de Spring MVC:
 * - CORS granular para la API REST y las vistas/imágenes públicas de invitación.
 * - Archivos estáticos del frontend (las páginas de la SPA van en SpaPageController).
 * - Cacheo HTTP inmutable de 1 año para assets estáticos hashed (/assets/**), noCache sin validadores para los
 *   entrypoints (index.html, sw.js) y noCache con ETag de contenido para el resto de archivos públicos.
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    /** Huella de cada archivo estático ya leído: el contenido del jar no cambia mientras corre el proceso. */
    private final ConcurrentHashMap<String, String> contentEtags = new ConcurrentHashMap<>();

    @Value("${app.cors.allowed-origins:https://porrapp.app,http://localhost:5173,http://localhost:8080}")
    private String allowedOrigins;

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        String[] origins = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);

        registry.addMapping("/api/**")
                .allowedOriginPatterns(origins)
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                .maxAge(3600);

        // La imagen Open Graph también se descarga desde el navegador para adjuntarla
        // como archivo en WhatsApp. Permitir GET desde los orígenes configurados.
        registry.addMapping("/join/**")
                .allowedOriginPatterns(origins)
                .allowedMethods("GET", "OPTIONS")
                .allowedHeaders("*")
                .maxAge(3600);
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // Bundles JS/CSS con hash inmutable generados por Vite: Cache por 1 año inmutable
        registry.addResourceHandler("/assets/**")
                .addResourceLocations("classpath:/static/assets/")
                .setCacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic().immutable());

        // Archivos dinámicos que no deben cachearse en cliente. Sin Last-Modified: dentro del
        // jar todos los archivos tienen la fecha fija de 1980, así que la revalidación con
        // If-Modified-Since respondía 304 tras cada despliegue y el navegador conservaba el
        // sw.js antiguo (el Service Worker nunca detectaba la versión nueva).
        registry.addResourceHandler("/index.html", "/sw.js", "/workbox-*.js")
                .addResourceLocations("classpath:/static/")
                .setCacheControl(CacheControl.noCache())
                .setUseLastModified(false);

        // Resto de archivos públicos (iconos, banderas, capturas, sonidos...). Las páginas de la SPA las
        // sirve SpaPageController; una dirección sin archivo ni página termina en un 404 real.
        // Sin Last-Modified, por lo mismo que arriba, pero con un ETag de su contenido: el navegador
        // revalida (no-cache) y recibe un 304 si no ha cambiado, y el archivo nuevo si cambia en un
        // despliegue, porque la huella sale de los bytes y no de la fecha de 1980 del jar.
        registry.addResourceHandler("/**")
                .addResourceLocations("classpath:/static/")
                .setCacheControl(CacheControl.noCache())
                .setUseLastModified(false)
                .setEtagGenerator(this::contentEtag);
    }

    /** SHA-256 del contenido del archivo (recortado), o null si no se puede leer: entonces va sin ETag. */
    private String contentEtag(Resource resource) {
        String key = resource.getDescription();
        String cached = contentEtags.get(key);
        if (cached != null) {
            return cached;
        }
        try (InputStream in = resource.getInputStream()) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[16 * 1024];
            for (int read; (read = in.read(buffer)) != -1; ) {
                digest.update(buffer, 0, read);
            }
            String etag = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(Arrays.copyOf(digest.digest(), 16));
            // Tomcat no comprime una respuesta con ETag fuerte, y el borde de Railway no comprime
            // `application/octet-stream`: el modelo 3D (.glb) lleva ETag débil para que salga en gzip.
            String filename = resource.getFilename();
            if (filename != null && filename.endsWith(".glb")) {
                etag = "W/\"" + etag + "\"";
            }
            contentEtags.put(key, etag);
            return etag;
        } catch (IOException | NoSuchAlgorithmException e) {
            return null;
        }
    }

    /**
     * ETag de la clasificación: si el cuerpo no ha cambiado se responde 304 sin reenviarlo, lo que
     * ahorra datos cuando muchas pantallas la piden a la vez tras cada aviso.
     */
    @Bean
    public FilterRegistrationBean<ShallowEtagHeaderFilter> leaderboardEtagFilter() {
        FilterRegistrationBean<ShallowEtagHeaderFilter> registration =
                new FilterRegistrationBean<>(new ShallowEtagHeaderFilter());
        registration.addUrlPatterns("/api/leaderboard", "/api/leaderboard/*");
        registration.setName("leaderboardEtagFilter");
        return registration;
    }
}
