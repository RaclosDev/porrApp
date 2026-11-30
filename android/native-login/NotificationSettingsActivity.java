package app.porrapp.twa;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;

/**
 * Abre los ajustes de notificaciones de PorrApp en Android.
 *
 * <p>Cuando las notificaciones de la app están desactivadas, la web ya no puede volver a pedir el
 * permiso: solo se pueden activar desde los ajustes del sistema. La web abre esta pantalla con
 * {@code intent://avisos#Intent;scheme=porrapp-auth;…;S.ruta=<ruta>;end}.
 *
 * <p>Chrome guarda una copia del permiso de la app y solo la vuelve a leer al abrir una ventana
 * nueva de la app: si al volver de los ajustes las notificaciones están activadas, se reabre la app
 * en la misma ruta (cerrando la ventana anterior) para que la web vea el permiso concedido.
 *
 * <p>Este archivo vive en {@code android/native-login/} del repositorio: {@code apply.mjs} lo copia
 * al proyecto que genera Bubblewrap.
 */
public class NotificationSettingsActivity extends Activity {
    private static final String ORIGIN = "https://porrapp.app";

    /** Si ya se salió a los ajustes: al volver a esta pantalla, se decide y se cierra. */
    private boolean leftToSettings;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            leftToSettings = savedInstanceState.getBoolean("leftToSettings");
            return;
        }
        try {
            startActivity(notificationSettings());
        } catch (ActivityNotFoundException e) {
            // Algunas capas de fabricante no tienen la pantalla de notificaciones por app.
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null)));
            } catch (ActivityNotFoundException ignored) {
                close();
            }
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        leftToSettings = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!leftToSettings) return;
        // La web solo abre esta pantalla cuando ve el permiso denegado: si ahora están activadas,
        // la copia de Chrome está desfasada.
        if (notificationsEnabled()) {
            reopenApp();
        }
        close();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("leftToSettings", leftToSettings);
    }

    private void close() {
        finish();
        overridePendingTransition(0, 0);
    }

    private boolean notificationsEnabled() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return true;
        NotificationManager manager = getSystemService(NotificationManager.class);
        return manager != null && manager.areNotificationsEnabled();
    }

    /** Abre la app de nuevo, en una tarea limpia, en la ruta desde la que se llamó. */
    private void reopenApp() {
        Uri.Builder url = Uri.parse(ORIGIN + safePath()).buildUpon();
        Uri parsed = url.build();
        if (parsed.getQueryParameter("app") == null) {
            url.appendQueryParameter("app", "android");
        }
        if (parsed.getQueryParameter("version") == null) {
            url.appendQueryParameter("version", String.valueOf(versionCode()));
        }
        Intent launch = new Intent(this, LauncherActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .setData(url.build())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(launch);
    }

    /** Solo rutas de la propia web: cualquier otra cosa vuelve al inicio. */
    private String safePath() {
        String path = getIntent().getStringExtra("ruta");
        if (path == null || !path.startsWith("/") || path.startsWith("//") || path.contains("\\")) {
            return "/";
        }
        return path;
    }

    private long versionCode() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            }
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private Intent notificationSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        }
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getPackageName(), null));
    }
}
