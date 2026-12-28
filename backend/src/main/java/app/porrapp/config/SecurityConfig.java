package app.porrapp.config;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.HeaderWriter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;

/**
 * Configuración global de Spring Security.
 * Define las reglas de acceso (Rutas públicas vs privadas), registra RateLimitingFilter,
 * CsrfOriginFilter y JwtAuthFilter, e implementa cabeceras de seguridad HTTP endurecidas
 * (CSP, HSTS, X-Content-Type-Options, etc.).
 * <p>
 * El CSRF de Spring Security está desactivado: la API se autentica con la cabecera
 * Authorization, que el navegador no manda solo, y las rutas que usan la cookie del refresh
 * token ({@code /api/auth/}) las protegen SameSite=Strict y {@link CsrfOriginFilter}.
 * </p>
 */
@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    /** Lecturas que no exigen sesión (GET y HEAD). */
    private static final String[] PUBLIC_READS = {
            "/api/tournaments/public/*",
            "/api/board/watch/*",
            "/api/board/catalog",
            "/api/predictions/**",
            "/api/matches/**",
            "/api/rules/**",
            "/api/leaderboard", "/api/leaderboard/**",
            "/api/groups/**",
            "/api/users/*/avatar/*",
            "/api/competitions/**",
            "/api/demo/data",
            "/api/abrir/**"
    };

    /** Hash del script inline de frontend/index.html que arregla la dirección y aplica el tema guardado antes de pintar. */
    static final String INDEX_THEME_SCRIPT_HASH = "'sha256-BUUeQDrPSJhA1/ZiW96KoneFuAegrjwno95XMQUhxXk='";
    /** Hash del script inline de frontend/index.html que decide si se enseña la portada prerenderizada. */
    static final String INDEX_LANDING_SCRIPT_HASH = "'sha256-gkTnp/vH9H1LXw1xX4p9pMSVFc4bSwq2nnbBfsCgDJM='";
    /** Hash del contenido de &lt;script type="speculationrules"&gt; de frontend/index.html. */
    static final String INDEX_SPECULATION_RULES_HASH = "'sha256-I3eLRc1Jk/ZvRCXECwqrMwPVfsi5QuCkSMpeXQKg2Fw='";
    /** Hash de onload="this.media = 'all'" de la hoja de fuentes de frontend/index.html. */
    static final String INDEX_FONT_ONLOAD_HASH = "'sha256-C6b/4Iv4ZcrPnfjsnUI/tt1KLtFSZRbC4PywNhjbLfw='";

    /** El portfolio del autor: la única web ajena que puede enseñar la demo dentro de un marco. */
    static final String PORTFOLIO_ORIGIN = "https://portfolio.raclos.es";

    /**
     * Quién puede enmarcar cada página: la aplicación, solo su propio dominio; la demo (/demo, con
     * datos de ejemplo y sin sesión), también el portfolio. Va después de la cabecera de la CSP.
     */
    static final HeaderWriter FRAMING = (request, response) -> {
        String path = request.getRequestURI();
        if (path.equals("/demo") || path.startsWith("/demo/")) {
            response.setHeader("Content-Security-Policy", response.getHeader("Content-Security-Policy")
                    .replace("frame-ancestors 'self'", "frame-ancestors 'self' " + PORTFOLIO_ORIGIN));
        } else {
            response.setHeader("X-Frame-Options", "SAMEORIGIN");
        }
    };

    private final JwtAuthFilter jwtAuthFilter;
    private final RateLimitingFilter rateLimitingFilter;
    private final CsrfOriginFilter csrfOriginFilter;
    private final MetricsTokenFilter metricsTokenFilter;

    /**
     * El filtro del token de métricas solo actúa dentro de la cadena de seguridad: registrado además como
     * filtro del servlet se ejecutaría antes, y la cadena no vería la autenticación que pone.
     */
    @Bean
    public FilterRegistrationBean<MetricsTokenFilter> metricsTokenFilterRegistration(MetricsTokenFilter filter) {
        FilterRegistrationBean<MetricsTokenFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> {})
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .exceptionHandling(ex -> ex.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.POST, "/api/auth/google/login").permitAll()
                // Registro e inicio de sesión con email y contraseña, y recuperarla por correo.
                .requestMatchers(HttpMethod.POST, "/api/auth/password/register", "/api/auth/password/register/confirm", "/api/auth/password/login",
                        "/api/auth/password/reset-request", "/api/auth/password/reset").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/auth/apple/login").permitAll()
                // Entrar con una llave de acceso: la propia firma de la llave autentica.
                .requestMatchers(HttpMethod.POST, "/api/auth/passkeys/login", "/api/auth/passkeys/login/options").permitAll()
                // Refresco y logout: se autentican con la cookie del refresh token.
                .requestMatchers(HttpMethod.POST, "/api/auth/session/**").permitAll()
                // Errores del navegador, también de visitantes sin sesión; con límite por IP.
                .requestMatchers(HttpMethod.POST, "/api/client-errors").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/push/receipts").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/push/native-state").permitAll()
                // La app de Android, sin sesión: lo que autoriza es su token de avisos, que solo ella conoce.
                .requestMatchers(HttpMethod.POST, "/api/push/native-token-changes", "/api/push/native-token-checks").permitAll()
                .requestMatchers("/actuator/health", "/actuator/health/liveness", "/actuator/info").permitAll()
                .requestMatchers(HttpMethod.GET, "/api/ws").permitAll()
                .requestMatchers("/api/predictions/mine", "/api/groups/mine", "/api/groups/mine/summary").authenticated()
                .requestMatchers("/api/groups/*/members").authenticated()
                .requestMatchers("/api/groups/*/competition/**").authenticated()
                // Lecturas públicas: cada controlador filtra los datos de ligas privadas. HEAD sigue
                // las mismas reglas que GET para los monitores de disponibilidad.
                .requestMatchers(HttpMethod.GET, PUBLIC_READS).permitAll()
                .requestMatchers(HttpMethod.HEAD, PUBLIC_READS).permitAll()
                .requestMatchers("/api/**").authenticated()
                .requestMatchers("/actuator/prometheus").hasRole(MetricsTokenFilter.ROLE)
                .requestMatchers("/actuator/**").denyAll()
                .requestMatchers("/**").permitAll()
            )
            .httpBasic(basic -> basic.disable())
            .formLogin(form -> form.disable())
            .headers(headers -> headers
                // La portada enseña la /demo dentro de un móvil. Quién puede enmarcar la web lo decide FRAMING.
                .frameOptions(frame -> frame.disable())
                .addHeaderWriter(FRAMING)
                .contentTypeOptions(content -> {})
                .referrerPolicy(ref -> ref.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                .httpStrictTransportSecurity(hsts -> hsts
                    .includeSubDomains(true)
                    .maxAgeInSeconds(31536000)
                    .preload(true)
                )
                .contentSecurityPolicy(csp -> csp
                    .policyDirectives("default-src 'self'; object-src 'none'; base-uri 'self'; " +
                            // Sin 'unsafe-inline': solo los scripts inline de index.html (tema, portada
                            // prerenderizada y reglas de precarga) y el onload de las fuentes, por su hash. Si cambian, hay que
                            // actualizar los hashes (lo comprueba cspHashes.test.ts en el frontend).
                            "script-src 'self' " + INDEX_THEME_SCRIPT_HASH + " " + INDEX_LANDING_SCRIPT_HASH
                            + " " + INDEX_SPECULATION_RULES_HASH
                            + " 'unsafe-hashes' "
                            + INDEX_FONT_ONLOAD_HASH + " https://accounts.google.com https://apis.google.com"
                            // Google Analytics: solo se carga si el visitante acepta la analítica.
                            + " https://www.googletagmanager.com"
                            // Umami: analítica sin cookies, se carga siempre (no necesita consentimiento).
                            + " https://cloud.umami.is"
                            // «Iniciar sesión con Apple»: su script solo se carga al pintar el botón.
                            + " https://appleid.cdn-apple.com"
                            // API de reproductor de YouTube: avisa al modo TV del póker cuando acaba cada canción.
                            + " https://www.youtube.com; " +
                            // accounts.google.com/gsi/style: la hoja de estilos del botón «Continuar con Google».
                            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; " +
                            "font-src 'self' https://fonts.gstatic.com; " +
                            // blob: para la vista previa local de una foto antes de subirla.
                            "img-src 'self' data: blob: https:; " +
                            // 'self' ya incluye el WebSocket del mismo origen (ws/wss). flagcdn, porque el service
                            // worker descarga las banderas con fetch() y eso lo rige connect-src, no img-src.
                            "connect-src 'self' https://accounts.google.com https://site.api.espn.com https://a.espncdn.com"
                            + " https://flagcdn.com"
                            + " https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com"
                            + " https://gateway.umami.is"
                            + " https://appleid.apple.com; " +
                            // Reproductor de música del modo TV del póker (YouTube y Spotify incrustados).
                            "frame-src 'self' https://accounts.google.com https://appleid.apple.com"
                            + " https://www.youtube-nocookie.com https://open.spotify.com; " +
                            "frame-ancestors 'self';")
                )
                .permissionsPolicyHeader(perm -> perm
                    .policy("camera=(), microphone=(), geolocation=()")
                )
            )
            .addFilterBefore(rateLimitingFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(csrfOriginFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(metricsTokenFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
