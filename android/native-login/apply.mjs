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
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..', 'app');
const MARK = 'porrapp-native-login';
const SETTINGS_MARK = 'porrapp-notification-settings';

const CREDENTIALS_VERSION = '1.5.0';
const GOOGLEID_VERSION = '1.1.1';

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

// Hasta la versión 9 la pantalla de ajustes era noHistory; ahora espera a que se vuelva de los
// ajustes para reabrir la app, así que se quita si el manifiesto ya venía con ella.
{
  const file = join(app, 'src', 'main', 'AndroidManifest.xml');
  const xml = readFileSync(file, 'utf8');
  const fixed = xml.replace(
    /(android:name="\.NotificationSettingsActivity"[\s\S]*?)\s*android:noHistory="true"/,
    '$1',
  );
  if (fixed !== xml) writeFileSync(file, fixed);
}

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

console.log(
  manifest || settings || monochrome || gradle
    ? 'native-login: aplicado al proyecto de Bubblewrap.'
    : 'native-login: ya estaba aplicado (Java y reglas copiados de nuevo).',
);
