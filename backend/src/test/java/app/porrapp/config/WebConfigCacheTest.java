package app.porrapp.config;

import app.porrapp.controller.SpaPageController;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.emptyOrNullString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Los archivos del jar llevan la fecha fija de 1980: si los entrypoints anunciaran
 * Last-Modified, la revalidación del navegador recibiría 304 tras un despliegue y el
 * Service Worker se quedaría en la versión anterior.
 */
@WebMvcTest(SpaPageController.class)
@Import({WebConfig.class, SecurityConfig.class, JwtAuthFilter.class, RateLimitingFilter.class, CsrfOriginFilter.class})
class WebConfigCacheTest {

    private static final String JAR_ENTRY_DATE = "Fri, 01 Feb 1980 00:00:00 GMT";

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private JwtUtil jwtUtil;

    @MockitoBean
    private app.porrapp.repository.UserAccountRepository userAccountRepository;

    @Test
    void serviceWorkerRevalidationAlwaysReturnsTheCurrentScript() throws Exception {
        mockMvc.perform(get("/sw.js").header("If-Modified-Since", JAR_ENTRY_DATE))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Last-Modified"))
                .andExpect(header().string("Cache-Control", "no-cache"));
    }

    @Test
    void indexRevalidationAlwaysReturnsTheCurrentDocument() throws Exception {
        mockMvc.perform(get("/index.html").header("If-Modified-Since", JAR_ENTRY_DATE))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Last-Modified"));
    }

    @Test
    void spaPageRevalidationAlwaysReturnsTheCurrentDocument() throws Exception {
        mockMvc.perform(get("/ranking").header("If-Modified-Since", JAR_ENTRY_DATE))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Last-Modified"));
    }

    @Test
    void serviceWorkerAndIndexCarryNoValidatorsAtAll() throws Exception {
        for (String path : new String[] {"/sw.js", "/index.html"}) {
            mockMvc.perform(get(path))
                    .andExpect(status().isOk())
                    .andExpect(header().doesNotExist("ETag"))
                    .andExpect(header().doesNotExist("Last-Modified"));
        }
    }

    @Test
    void unhashedStaticFilesRevalidateByContentWithAnEtag() throws Exception {
        String etag = mockMvc.perform(get("/prueba-validadores.txt"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-cache"))
                .andExpect(header().string("ETag", not(emptyOrNullString())))
                .andExpect(header().doesNotExist("Last-Modified"))
                .andReturn().getResponse().getHeader("ETag");

        // Mismo contenido: el navegador recibe un 304 y no vuelve a bajar el archivo.
        mockMvc.perform(get("/prueba-validadores.txt").header("If-None-Match", etag))
                .andExpect(status().isNotModified());
        // Otro contenido (un archivo cambiado en un despliegue): 200 completo.
        mockMvc.perform(get("/prueba-validadores.txt").header("If-None-Match", "\"otra-huella\""))
                .andExpect(status().isOk());
        // La fecha de 1980 del jar sigue sin servir como validador.
        mockMvc.perform(get("/prueba-validadores.txt").header("If-Modified-Since", JAR_ENTRY_DATE))
                .andExpect(status().isOk());
    }
}
