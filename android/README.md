# App de Android (Google Play)

La app de Android es una [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity):
abre `https://porrapp.app/?app=android&login=nativo` a pantalla completa con Chrome y se
actualiza con cada despliegue de la web. Solo hay que publicar otra versión en Play para cambiar
el icono, el nombre, los colores o el código nativo.

El único código nativo es «Continuar con Google» (`native-login/`): una pantalla transparente que
abre el selector de cuentas de Android (Credential Manager) y devuelve el ID token a la web en el
fragmento de la URL. `?login=nativo` le dice a la web que esta versión de la app lo trae; las
anteriores siguen con el botón de Google de la web. El flujo está explicado en
`frontend/src/services/androidGoogleSignIn.ts`.

Dentro de la app (`frontend/src/services/androidApp.ts`) se ocultan las donaciones y los precios
de los planes: Google Play no admite pagos digitales fuera de su sistema de cobro.

## Generar el paquete

Requiere Node. La primera vez, Bubblewrap ofrece descargar el JDK y el SDK de Android.

```sh
npm i -g @bubblewrap/cli
cd android
bubblewrap update --skipVersionUpgrade  # rehace el proyecto Gradle a partir de twa-manifest.json
node native-login/apply.mjs             # vuelve a añadir el acceso nativo de Google
bubblewrap build                        # genera app-release-bundle.aab firmado
```

`bubblewrap update` borra lo que no sale de sus plantillas: hay que ejecutar
`native-login/apply.mjs` después de cada `update` (no duplica nada si se repite). Si
`bubblewrap build` pregunta si regenerar el proyecto, contesta que no.

La primera compilación crea la clave de subida `porrapp-upload.keystore`. **No se sube al
repositorio** (ya está en `.gitignore`). Guárdala junto con su contraseña fuera del equipo: sin
ella no se pueden subir versiones nuevas.

Para cada versión nueva, sube `appVersionCode` y `appVersionName` en `twa-manifest.json` (o quita
`--skipVersionUpgrade` y deja que `bubblewrap update` los suba).

## Acceso con Google nativo

El selector de cuentas de Android solo funciona si Google reconoce la app. En
[Google Cloud Console](https://console.cloud.google.com/apis/credentials), en el mismo proyecto
que el cliente OAuth web de PorrApp:

1. _Crear credenciales_ → _ID de cliente de OAuth_ → tipo **Android**.
2. Nombre del paquete: `app.porrapp.twa`.
3. Huella SHA-1 del certificado de firma de apps de Google (Play Console → _Integridad de la app_
   → _Firma de apps_). Crea un segundo cliente Android igual con la SHA-1 de la clave de subida
   (`keytool -list -v -keystore porrapp-upload.keystore`) para probar los `.apk` instalados a mano.

No hay que copiar el id de esos clientes en ningún sitio: la app pide el token para el cliente web
(está en `native-login/GoogleSignInActivity.java`), y el backend lo valida como siempre. Sin el
cliente Android, el selector falla y la app pasa al botón de Google de la web.

## Verificar el dominio

Sin este paso la app muestra la barra de direcciones de Chrome.

1. En Play Console → _Integridad de la app_ → _Firma de apps_, copia la huella SHA-256 del
   certificado de firma de apps de Google. Si vas a probar el `.aab` instalándolo a mano, copia
   también la de la clave de subida (`keytool -list -v -keystore porrapp-upload.keystore`).
2. Crea `frontend/public/.well-known/assetlinks.json`:

   ```json
   [
     {
       "relation": ["delegate_permission/common.handle_all_urls"],
       "target": {
         "namespace": "android_app",
         "package_name": "app.porrapp.twa",
         "sha256_cert_fingerprints": ["AA:BB:..."]
       }
     }
   ]
   ```

3. Tras desplegarlo, comprueba que `https://porrapp.app/.well-known/assetlinks.json` responde.

## Avisos nativos

Desde la versión 11 los avisos los muestra la propia app (Firebase Cloud Messaging) y no Chrome. La
app le pasa a la web su token en la URL de arranque y la web lo registra en el servidor; el flujo
está explicado en `native-login/NativePush.java` y `frontend/src/services/nativePush.ts`.

Google puede cambiar ese token o darlo por caducado con la app instalada. Desde la versión 15 la app
se ocupa de que el servidor no se quede con uno muerto:

- Al abrirse espera un momento al token que Firebase tiene ahora, no al de la vez anterior.
- Cuando cambia, se lo dice al servidor sin esperar a que se abra la web
  (`POST /api/push/native-token-changes`).
- Una vez al día pregunta si Google sigue admitiendo el suyo y, si no, pide otro
  (`POST /api/push/native-token-checks`).
- `TokenRefreshJob` repite lo anterior una vez al mes aunque la app no se abra. Para seguir
  programado tras reiniciar el móvil necesita el permiso `RECEIVE_BOOT_COMPLETED`, que no se pregunta
  al usuario.
- El token queda fuera de la copia de seguridad de Android y del traspaso a otro móvil
  (`res/xml/porrapp_backup_rules.xml` y `porrapp_data_extraction_rules.xml`, que escribe `apply.mjs`).

## Publicar

Las cuentas personales de Play Console deben pasar una prueba cerrada con al menos 12 testers
durante 14 días seguidos antes de publicar en producción.
