#!/usr/bin/env node
/**
 * Añade «Continuar con Google» nativo (Credential Manager) al proyecto que genera Bubblewrap.
 *
 * `bubblewrap update` rehace el proyecto Gradle a partir de twa-manifest.json y borra lo que no
 * sale de sus plantillas, así que hay que volver a aplicarlo después de cada `update`:
 *
 *   node native-login/apply.mjs
 *
 * Copia GoogleSignInActivity.java, NotificationSettingsActivity.java (abre los ajustes de
 * notificaciones de la app) y las reglas de R8, registra las dos Activity en el manifiesto y añade
 * las dependencias a app/build.gradle. Se puede ejecutar varias veces: no duplica nada.
 *
 * También los avisos nativos por Firebase Cloud Messaging (NativePush*.java,
 * PorrAppMessagingService.java y un LauncherActivity.java propio). Necesita android/google-services.json,
 * que se descarga de la consola de Firebase y no se sube al repositorio.
 *
 * Y lo que mantiene vivo el token de avisos: TokenRefreshJob.java, que lo renueva una vez al mes
 * aunque la app no se abra, y las reglas que lo dejan fuera de la copia de seguridad de Android (un
 * token restaurado en otro móvil ya no vale).
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..', 'app');
const MARK = 'porrapp-native-login';
const SETTINGS_MARK = 'porrapp-notification-settings';
const PUSH_MARK = 'porrapp-native-push';
const TOKEN_MARK = 'porrapp-token-refresh';
const BACKUP_MARK = 'porrapp-backup-rules';

const CREDENTIALS_VERSION = '1.5.0';
const GOOGLEID_VERSION = '1.1.1';
const FIREBASE_MESSAGING_VERSION = '24.1.2';

function fail(message) {
  console.error(`native-login: ${message}`);
  process.exit(1);
}

function patch(file, edit, mark = MARK) {
  const before = readFileSync(file, 'utf8');
  if (before.includes(mark)) return false;
  const after = edit(before);
  if (after === before) fail(`no se ha encontrado dónde tocar ${file}`);
  writeFileSync(file, after);
  return true;
}

// La web sabe qué versión de la app la abre por `version=` en la URL de inicio (aviso de versión
// nueva): tiene que ser el mismo número que el versionCode.
const twa = JSON.parse(readFileSync(join(here, '..', 'twa-manifest.json'), 'utf8'));
const startVersion = new URL(twa.startUrl, 'https://porrapp.app').searchParams.get('version');
if (startVersion !== String(twa.appVersionCode)) {
  fail(
    `startUrl lleva version=${startVersion} y appVersionCode es ${twa.appVersionCode}: ` +
      'ponlos iguales en twa-manifest.json',
  );
}

if (!existsSync(join(app, 'build.gradle'))) {
  fail('no está el proyecto de Bubblewrap: ejecuta antes `bubblewrap update` en android/');
}

copyFileSync(
  join(here, 'GoogleSignInActivity.java'),
  join(app, 'src', 'main', 'java', 'app', 'porrapp', 'twa', 'GoogleSignInActivity.java'),
);
copyFileSync(
  join(here, 'NotificationSettingsActivity.java'),
  join(app, 'src', 'main', 'java', 'app', 'porrapp', 'twa', 'NotificationSettingsActivity.java'),
);
copyFileSync(join(here, 'proguard-native-login.pro'), join(app, 'proguard-native-login.pro'));
// Avisos nativos: el LauncherActivity propio sustituye al que genera Bubblewrap.
for (const file of [
  'NativePush.java',
  'NativePushActivity.java',
  'PorrAppMessagingService.java',
  'LauncherActivity.java',
  'TokenRefreshJob.java',
]) {
  copyFileSync(join(here, file), join(app, 'src', 'main', 'java', 'app', 'porrapp', 'twa', file));
}

// Configuración de Firebase de la app (la que el plugin google-services sacaría del JSON).
const googleServicesFile = join(here, '..', 'google-services.json');
if (!existsSync(googleServicesFile)) {
  fail(
    'falta android/google-services.json: descárgalo de la consola de Firebase (app app.porrapp.twa)',
  );
}
const googleServices = JSON.parse(readFileSync(googleServicesFile, 'utf8'));
const firebaseClient = googleServices.client?.find(
  (client) => client.client_info?.android_client_info?.package_name === 'app.porrapp.twa',
);
const firebaseValues = {
  google_app_id: firebaseClient?.client_info?.mobilesdk_app_id,
  gcm_defaultSenderId: googleServices.project_info?.project_number,
  google_api_key: firebaseClient?.api_key?.[0]?.current_key,
  project_id: googleServices.project_info?.project_id,
  google_storage_bucket: googleServices.project_info?.storage_bucket,
};
for (const [name, value] of Object.entries(firebaseValues)) {
  if (!value && name !== 'google_storage_bucket') fail(`google-services.json no trae ${name}`);
}
const escapeXml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const manifest = patch(join(app, 'src', 'main', 'AndroidManifest.xml'), (xml) =>
  xml.replace(
    /(\s*)<\/application>/,
    `
        <!-- ${MARK}: selector de cuentas de Google nativo (android/native-login). -->
        <activity android:name=".GoogleSignInActivity"
            android:exported="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="porrapp-auth" android:host="google" />
            </intent-filter>
        </activity>
$1</application>`,
  ),
);

const settings = patch(
  join(app, 'src', 'main', 'AndroidManifest.xml'),
  (xml) =>
    xml.replace(
      /(\s*)<\/application>/,
      `
        <!-- ${SETTINGS_MARK}: abre los ajustes de notificaciones de la app (android/native-login). -->
        <activity android:name=".NotificationSettingsActivity"
            android:exported="true"
            android:excludeFromRecents="true"
            android:noHistory="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="porrapp-auth" android:host="avisos" />
            </intent-filter>
        </activity>
$1</application>`,
    ),
  SETTINGS_MARK,
);

// Pantalla de arranque: la marca sin fondo (clara y oscura) en vez del icono con su cuadrado crema,
// sobre un fondo que sigue el modo oscuro del móvil. Y la capa monocroma del icono para los iconos
// temáticos de Android 13. Las imágenes salen de make_splash.py.
const res = join(app, 'src', 'main', 'res');
cpSync(join(here, 'res'), res, { recursive: true });
mkdirSync(join(res, 'values-night'), { recursive: true });
writeFileSync(
  join(res, 'values-night', 'porrapp-colors.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- ${SETTINGS_MARK}: fondo de la pantalla de arranque en modo oscuro (android/native-login). -->
<resources>
    <color name="backgroundColor">#0C0D10</color>
</resources>
`,
);
const launcherIcon = join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml');
const monochrome = patch(
  launcherIcon,
  (xml) =>
    xml.replace(
      /(\s*)<\/adaptive-icon>/,
      `
    <!-- porrapp-monochrome -->
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />$1</adaptive-icon>`,
    ),
  'porrapp-monochrome',
);

const gradle = patch(join(app, 'build.gradle'), (text) => {
  if (
    !/minifyEnabled true/.test(text) ||
    !/androidbrowserhelper:androidbrowserhelper:/.test(text)
  ) {
    return text;
  }
  return text
    .replace(
      /(minifyEnabled true)/,
      `$1\n            // ${MARK}\n            proguardFiles 'proguard-native-login.pro'`,
    )
    .replace(
      /(implementation 'com\.google\.androidbrowserhelper:androidbrowserhelper:[^']+')/,
      `$1

    // ${MARK}: selector de cuentas de Google nativo (android/native-login).
    implementation 'androidx.credentials:credentials:${CREDENTIALS_VERSION}'
    implementation 'androidx.credentials:credentials-play-services-auth:${CREDENTIALS_VERSION}'
    implementation 'com.google.android.libraries.identity.googleid:googleid:${GOOGLEID_VERSION}'`,
    );
});

mkdirSync(join(res, 'values'), { recursive: true });
writeFileSync(
  join(res, 'values', 'porrapp-firebase.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- ${PUSH_MARK}: configuración de Firebase (android/google-services.json). -->
<resources>
${Object.entries(firebaseValues)
  .filter(([, value]) => value)
  .map(
    ([name, value]) =>
      `    <string name="${name}" translatable="false">${escapeXml(value)}</string>`,
  )
  .join('\n')}
</resources>
`,
);

const pushManifest = patch(
  join(app, 'src', 'main', 'AndroidManifest.xml'),
  (xml) =>
    xml.replace(
      /(\s*)<\/application>/,
      `
        <!-- ${PUSH_MARK}: avisos nativos por Firebase Cloud Messaging (android/native-login). -->
        <activity android:name=".NativePushActivity"
            android:exported="true"
            android:excludeFromRecents="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="porrapp-auth" android:host="avisos-nativos" />
            </intent-filter>
        </activity>
        <service android:name=".PorrAppMessagingService"
            android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon"
            android:resource="@drawable/ic_notification_icon" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="avisos" />
$1</application>`,
    ),
  PUSH_MARK,
);

const pushGradle = patch(
  join(app, 'build.gradle'),
  (text) =>
    text.replace(
      /(implementation 'com\.google\.androidbrowserhelper:androidbrowserhelper:[^']+')/,
      `$1

    // ${PUSH_MARK}: avisos nativos por Firebase Cloud Messaging (android/native-login).
    implementation 'com.google.firebase:firebase-messaging:${FIREBASE_MESSAGING_VERSION}'`,
    ),
  PUSH_MARK,
);

// Renovación mensual del token: un JobService del sistema, sin dependencias nuevas.
const tokenManifest = patch(
  join(app, 'src', 'main', 'AndroidManifest.xml'),
  (xml) =>
    xml
      .replace(
        /(\s*)<application/,
        `$1<!-- ${TOKEN_MARK}: la renovación mensual del token sigue programada tras reiniciar el móvil. -->$1<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED"/>$1<application`,
      )
      .replace(
        /(\s*)<\/application>/,
        `
        <service android:name=".TokenRefreshJob"
            android:exported="false"
            android:permission="android.permission.BIND_JOB_SERVICE" />
$1</application>`,
      ),
  TOKEN_MARK,
);

// El token de avisos (y los que guarda Firebase) no entran en la copia de seguridad ni en el traspaso
// a otro móvil: allí Google ya no los admite y la app los seguiría entregando.
const backupExcludes = [
  'porrapp-avisos.xml',
  'com.google.firebase.messaging.xml',
  'com.google.android.gms.appid.xml',
]
  .map((file) => `<exclude domain="sharedpref" path="${file}" />`)
  .join('\n        ');
mkdirSync(join(res, 'xml'), { recursive: true });
writeFileSync(
  join(res, 'xml', 'porrapp_backup_rules.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- ${BACKUP_MARK}: copia de seguridad hasta Android 11 (android/native-login). -->
<full-backup-content>
    ${backupExcludes.replace(/\n {8}/g, '\n    ')}
</full-backup-content>
`,
);
writeFileSync(
  join(res, 'xml', 'porrapp_data_extraction_rules.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- ${BACKUP_MARK}: copia en la nube y traspaso entre móviles desde Android 12 (android/native-login). -->
<data-extraction-rules>
    <cloud-backup>
        ${backupExcludes}
    </cloud-backup>
    <device-transfer>
        ${backupExcludes}
    </device-transfer>
</data-extraction-rules>
`,
);
const backupManifest = patch(
  join(app, 'src', 'main', 'AndroidManifest.xml'),
  (xml) =>
    xml.replace(
      /android:allowBackup="true"/,
      `android:allowBackup="true"
        android:fullBackupContent="@xml/porrapp_backup_rules"
        android:dataExtractionRules="@xml/porrapp_data_extraction_rules"`,
    ),
  // La marca va en un atributo: dentro de la etiqueta <application no cabe un comentario.
  'porrapp_backup_rules',
);

console.log(
  manifest ||
    settings ||
    monochrome ||
    gradle ||
    pushManifest ||
    pushGradle ||
    tokenManifest ||
    backupManifest
    ? 'native-login: aplicado al proyecto de Bubblewrap.'
    : 'native-login: ya estaba aplicado (Java y reglas copiados de nuevo).',
);
