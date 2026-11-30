# App de Android (Google Play)

La app de Android es una [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity):
abre `https://porrapp.app/?app=android` a pantalla completa con Chrome. No lleva código propio y
se actualiza con cada despliegue de la web. Solo hay que publicar otra versión en Play para
cambiar el icono, el nombre o los colores.

Dentro de la app (`frontend/src/services/androidApp.ts`) se ocultan las donaciones y los precios
de los planes: Google Play no admite pagos digitales fuera de su sistema de cobro.

## Generar el paquete

Requiere Node. La primera vez, Bubblewrap ofrece descargar el JDK y el SDK de Android.

```sh
npm i -g @bubblewrap/cli
cd android
bubblewrap update   # crea el proyecto Gradle a partir de twa-manifest.json
bubblewrap build    # genera app-release-bundle.aab firmado
```

La primera compilación crea la clave de subida `porrapp-upload.keystore`. **No se sube al
repositorio** (ya está en `.gitignore`). Guárdala junto con su contraseña fuera del equipo: sin
ella no se pueden subir versiones nuevas.

Para cada versión nueva, sube `appVersionCode` y `appVersionName` en `twa-manifest.json`.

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

## Publicar

Las cuentas personales de Play Console deben pasar una prueba cerrada con al menos 12 testers
durante 14 días seguidos antes de publicar en producción.
