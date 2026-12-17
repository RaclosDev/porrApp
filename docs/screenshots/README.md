# Capturas del README

Capturas renovadas en diciembre de 2026 sobre la [demo pública](https://porrapp.app/demo) con el tema oscuro por defecto: viewport móvil de **402 × 874 px CSS** a densidad 3× y reducidas a PNG de 804 × 1748. Muestran la aplicación real, con sus fuentes, estilos y navegación móvil; la demo responde en el navegador con cuatro ligas de ejemplo y participantes, predicciones y clasificaciones **ficticios**.

| Archivos                                                    | Origen                                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `league-home`, `matchday`, `league-ranking`, `player-card`  | Liga de LaLiga por jornadas. `matchday` lleva unas elecciones 1X2 marcadas antes de capturar; `player-card` es el cromo que se abre al tocar a Aitana. |
| `home`, `bracket`, `groups`                                 | Porra del Mundial ya terminada.                                                                                                                        |
| `ufc`                                                       | Porra de UFC con la velada abierta.                                                                                                                    |
| `poker-home`, `poker-table`, `poker-history`, `poker-stats` | Liga de póker ([`/demo?liga=poker`](https://porrapp.app/demo?liga=poker)): los mismos participantes, un torneo en juego y seis cerrados.               |

Los escudos, las banderas y las fotos de los luchadores son los que la aplicación recibe de sus proveedores de datos; las fotos de los participantes son retratos de stock de [randomuser.me](https://randomuser.me). Todas aparecen en el README principal; `league-home` también en la portada de `frontend/scripts/og/portada.html`.

`hero.jpg` combina capturas del inicio de LaLiga, del Mundial terminado y de la liga de póker dentro de una composición de teléfonos. El [generador compartido](https://github.com/RaclosDev/RaclosDev/tree/main/scripts) mantiene la misma composición en el perfil y los proyectos. Las capturas no acreditan el tamaño de la comunidad.

## Regenerar

No hacen falta backend, credenciales ni base de datos. Desde la raíz, con Node.js 22+:

```bash
npm --prefix frontend ci
npx --prefix frontend playwright install chromium
node docs/screenshots/capture.mjs
```

Por defecto captura la demo pública de `https://porrapp.app` a densidad 2× (el mismo tamaño final, 804 × 1748). Acepta otra URL base como argumento, por ejemplo `http://127.0.0.1:5173` con `npm --prefix frontend run dev -- --host 127.0.0.1` en otra terminal. El script entra en cada liga de la demo, rechaza las cookies, oculta el aviso y el selector de ligas, espera las fuentes y las imágenes visibles, y falla si hay desbordamiento horizontal, errores de la página, texto que nombre la demo, avatares con iniciales en lugar de foto o avisos flotantes. Las fechas de la demo son relativas al día en que se ejecuta.
