package app.porrapp.twa;

import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

/**
 * Arranque de la app: sustituye al {@code LauncherActivity} que genera Bubblewrap.
 *
 * <p>Además de abrir la web (la Trusted Web Activity), pide el permiso de notificaciones la primera
 * vez, como cualquier app nativa, y espera un momento al token que Firebase tiene ahora. Así la web
 * recibe en la URL el estado real de los avisos de este móvil (ver {@link NativePush}). Después, en
 * segundo plano, mantiene el token al día en el servidor y deja programada la renovación mensual.
 *
 * <p>Este archivo vive en {@code android/native-login/} del repositorio: {@code apply.mjs} lo copia
 * al proyecto que genera Bubblewrap, encima del suyo.
 */
public class LauncherActivity extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    private static final int PERMISSION_REQUEST = 41;

    private Boolean askOnLaunch;
    private boolean waiting;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Fijar la orientación cuelga la app en Android 8.0 por el fondo transparente (Bubblewrap #496).
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
        NativePush.ensureChannel(this);
        TokenRefreshJob.schedule(this);
        if (isFinishing()) return;
        if (savedInstanceState != null || shouldLaunchImmediately()) {
            NativePush.refreshToken(this);
            NativePush.keepTokenCurrentInBackground(this);
            return;
        }
        waiting = true;
        if (askOnLaunch()) {
            NativePush.requestPermission(this, PERMISSION_REQUEST);
        } else {
            NativePush.fetchToken(this, NativePush.tokenWaitMs(this), this::launchOnce);
        }
    }

    private boolean askOnLaunch() {
        if (askOnLaunch == null) askOnLaunch = NativePush.shouldAskOnLaunch(this);
        return askOnLaunch;
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        return !askOnLaunch() && !NativePush.waitsForToken(this);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != PERMISSION_REQUEST) return;
        if (NativePush.enabled(this)) {
            NativePush.fetchToken(this, NativePush.tokenWaitMs(this), this::launchOnce);
        } else {
            launchOnce();
        }
    }

    private void launchOnce() {
        if (!waiting || isFinishing()) return;
        waiting = false;
        launchTwa();
        NativePush.keepTokenCurrentInBackground(this);
    }

    @Override
    protected Uri getLaunchingUrl() {
        return NativePush.decorate(this, super.getLaunchingUrl());
    }
}
