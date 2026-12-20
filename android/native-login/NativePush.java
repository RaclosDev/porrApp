package app.porrapp.twa;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.core.app.NotificationManagerCompat;

import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Avisos nativos de la app: el permiso de notificaciones de Android y el token de Firebase Cloud
 * Messaging con el que el servidor envía los avisos a este móvil.
 *
 * <p>La web no puede preguntarle nada a la app: se lo cuenta la app en la URL cada vez que la abre
 * (ver {@link #decorate}): {@code ?avisos=si|no|preguntar} y {@code #avisos-token=<token>}. La web
 * solo se fía del token si la carga viene de la app (referrer {@code android-app://…}), y la app
 * borra cualquier valor de esos parámetros que traiga un enlace antes de poner los suyos.
 *
 * <p>Google puede cambiar el token o darlo por caducado con la app instalada (una restauración, un
 * fallo del móvil, una rotación suya). Para que el servidor no se quede con uno muerto:
 * <ul>
 *   <li>al abrir la app se espera un momento al token que Firebase tiene ahora, no al que se guardó
 *       la vez anterior;</li>
 *   <li>cuando cambia, la app se lo dice al servidor sin esperar a que se abra la web
 *       ({@link #reportTokenChange});</li>
 *   <li>una vez al día pregunta al servidor si Google sigue admitiendo el suyo y, si no, pide otro
 *       ({@link #renewIfDead});</li>
 *   <li>{@link TokenRefreshJob} repite todo esto una vez al mes aunque la app no se abra.</li>
 * </ul>
 * El token no entra en la copia de seguridad de Android: restaurado en otro móvil ya no vale.
 *
 * <p>Este archivo vive en {@code android/native-login/} del repositorio: {@code apply.mjs} lo copia
 * al proyecto que genera Bubblewrap.
 */
final class NativePush {
    static final String ORIGIN = "https://porrapp.app";
    static final String CHANNEL_ID = "avisos";
    private static final String TAG = "PorrAppAvisos";
    private static final String PREFS = "porrapp-avisos";
    private static final String KEY_TOKEN = "token";
    /** El token que el servidor puede tener todavía, mientras no se le haya dicho que ha cambiado. */
    private static final String KEY_PREVIOUS_TOKEN = "token-anterior";
    private static final String KEY_CHECKED_AT = "token-comprobado";
    private static final long CHECK_EVERY_MS = TimeUnit.DAYS.toMillis(1);
    private static final long TOKEN_WAIT_MS = 3_000;
    private static final long FRESH_TOKEN_WAIT_MS = 700;
    private static final String KEY_ASKED = "permiso-pedido";
    private static final String STATE_PARAM = "avisos";
    private static final String TOKEN_FRAGMENT = "avisos-token=";

    private NativePush() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    /** Android 13+ pide el permiso; antes las notificaciones vienen activadas de serie. */
    static boolean canRequest(Activity activity) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || enabled(activity)) return false;
        return !prefs(activity).getBoolean(KEY_ASKED, false)
                || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS);
    }

    /** Al abrir la app por primera vez se pide el permiso, como en cualquier app nativa. */
    static boolean shouldAskOnLaunch(Context context) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && !enabled(context)
                && !prefs(context).getBoolean(KEY_ASKED, false);
    }

    static void requestPermission(Activity activity, int requestCode) {
        prefs(activity).edit().putBoolean(KEY_ASKED, true).apply();
        activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, requestCode);
    }

    /** si: activadas; preguntar: se puede mostrar el diálogo de Android; no: solo en los ajustes. */
    static String state(Activity activity) {
        if (enabled(activity)) return "si";
        return canRequest(activity) ? "preguntar" : "no";
    }

    static String token(Context context) {
        return prefs(context).getString(KEY_TOKEN, null);
    }

    /**
     * Guarda el token que da Firebase. Si es distinto del que había, apunta el anterior para decirle
     * al servidor que ha cambiado: mientras no se entere, sigue mandando los avisos al viejo.
     */
    static void saveToken(Context context, String token) {
        if (token == null || token.isEmpty()) return;
        SharedPreferences prefs = prefs(context);
        String previous = prefs.getString(KEY_TOKEN, null);
        if (token.equals(previous)) return;
        SharedPreferences.Editor editor = prefs.edit().putString(KEY_TOKEN, token);
        // Con un cambio aún sin contar, el servidor sigue con el más antiguo: ese es el que hay que citar.
        if (previous != null && prefs.getString(KEY_PREVIOUS_TOKEN, null) == null) {
            editor.putString(KEY_PREVIOUS_TOKEN, previous);
        }
        editor.apply();
    }

    private static boolean firebaseReady(Context context) {
        return !FirebaseApp.getApps(context).isEmpty();
    }

    /**
     * Con los avisos activados se espera al token de Firebase antes de abrir la web, también si ya
     * hay uno guardado: puede haber cambiado desde la última vez, y la web tiene que recibir el de ahora.
     */
    static boolean waitsForToken(Context context) {
        return enabled(context) && firebaseReady(context);
    }

    /** Lo que se espera: Firebase contesta al momento si ya tiene el token; sin ninguno, algo más. */
    static long tokenWaitMs(Context context) {
        return token(context) == null ? TOKEN_WAIT_MS : FRESH_TOKEN_WAIT_MS;
    }

    /**
     * Pide el token a Firebase y llama a {@code done} en el hilo principal al tenerlo, al fallar o
     * a los {@code timeoutMs}, lo que llegue antes.
     */
    static void fetchToken(Context context, long timeoutMs, Runnable done) {
        Context app = context.getApplicationContext();
        Handler main = new Handler(Looper.getMainLooper());
        boolean[] called = {false};
        Runnable finish = () -> {
            if (called[0]) return;
            called[0] = true;
            done.run();
        };
        if (!firebaseReady(app)) {
            main.post(finish);
            return;
        }
        main.postDelayed(finish, timeoutMs);
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful()) saveToken(app, task.getResult());
                else Log.w(TAG, "Firebase no ha dado el token", task.getException());
                main.post(finish);
            });
        } catch (RuntimeException e) {
            Log.w(TAG, "Firebase no está disponible", e);
            main.post(finish);
        }
    }

    /** Pide el token en segundo plano, para la próxima vez que se abra la web. */
    static void refreshToken(Context context) {
        if (enabled(context) && firebaseReady(context)) fetchToken(context, 30_000, () -> { });
    }

    /** POST sin sesión al servidor. @return el código de la respuesta, o 0 si no ha habido respuesta */
    static int post(String path, String json) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(ORIGIN + path).openConnection();
            connection.setConnectTimeout(5_000);
            connection.setReadTimeout(20_000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
            return connection.getResponseCode();
        } catch (Exception e) {
            Log.w(TAG, "No se pudo hablar con el servidor");
            return 0;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /** Sin respuesta, con demasiadas peticiones o con un fallo del servidor, se vuelve a intentar otro día. */
    private static boolean answered(int status) {
        return status != 0 && status != 429 && status < 500;
    }

    /**
     * Le dice al servidor que este móvil tiene un token nuevo, para que pase a él sin esperar a que se
     * abra la web. No lleva sesión: el token anterior, que solo conocen este móvil y el servidor, es lo
     * que autoriza el cambio. Si el servidor no tenía el anterior, la web registrará el nuevo al
     * abrirse. Hace una petición de red: no llamar desde el hilo principal.
     */
    static void reportTokenChange(Context context) {
        SharedPreferences prefs = prefs(context);
        String previous = prefs.getString(KEY_PREVIOUS_TOKEN, null);
        String current = prefs.getString(KEY_TOKEN, null);
        if (previous == null || current == null) return;
        if (previous.equals(current)) {
            prefs.edit().remove(KEY_PREVIOUS_TOKEN).apply();
            return;
        }
        String json;
        try {
            json = new JSONObject().put("previous", previous).put("current", current).toString();
        } catch (Exception e) {
            return;
        }
        if (answered(post("/api/push/native-token-changes", json))) {
            prefs.edit().remove(KEY_PREVIOUS_TOKEN).apply();
        }
    }

    /**
     * Una vez al día pregunta al servidor si Google sigue admitiendo el token de este móvil. Si no
     * (410), lo borra y pide otro a Firebase: seguir entregando uno muerto deja el móvil sin avisos
     * aunque parezcan activados. Hace peticiones de red: no llamar desde el hilo principal.
     */
    static void renewIfDead(Context context) {
        String token = token(context);
        if (token == null || !firebaseReady(context)) return;
        SharedPreferences prefs = prefs(context);
        long now = System.currentTimeMillis();
        long checkedAt = prefs.getLong(KEY_CHECKED_AT, 0);
        if (checkedAt <= now && now - checkedAt < CHECK_EVERY_MS) return;
        int status;
        try {
            status = post("/api/push/native-token-checks", new JSONObject().put("token", token).toString());
        } catch (Exception e) {
            return;
        }
        if (!answered(status)) return;
        prefs.edit().putLong(KEY_CHECKED_AT, now).apply();
        if (status != HttpURLConnection.HTTP_GONE) return;
        try {
            Tasks.await(FirebaseMessaging.getInstance().deleteToken(), 20, TimeUnit.SECONDS);
            saveToken(context, Tasks.await(FirebaseMessaging.getInstance().getToken(), 20, TimeUnit.SECONDS));
        } catch (Exception e) {
            Log.w(TAG, "No se pudo pedir un token nuevo", e);
        }
    }

    /** Pide a Firebase el token de ahora y lo guarda. Espera a la red: no llamar desde el hilo principal. */
    static void fetchTokenNow(Context context) {
        if (!firebaseReady(context)) return;
        try {
            saveToken(context, Tasks.await(FirebaseMessaging.getInstance().getToken(), 30, TimeUnit.SECONDS));
        } catch (Exception e) {
            Log.w(TAG, "Firebase no ha dado el token", e);
        }
    }

    /**
     * Lo que mantiene al día el token en el servidor, en orden. No llamar desde el hilo principal.
     * De una en una: el arranque de la app y la renovación mensual pueden coincidir, y dos a la vez
     * preguntarían dos veces por el mismo token o pedirían dos tokens nuevos.
     */
    static synchronized void keepTokenCurrent(Context context) {
        reportTokenChange(context);
        renewIfDead(context);
        reportTokenChange(context);
    }

    /** {@link #keepTokenCurrent} en segundo plano, al abrir la app. */
    static void keepTokenCurrentInBackground(Context context) {
        Context app = context.getApplicationContext();
        if (!enabled(app) || !firebaseReady(app)) return;
        new Thread(() -> keepTokenCurrent(app), "porrapp-avisos").start();
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Avisos", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Predicciones pendientes, resultados y novedades de tus ligas");
        manager.createNotificationChannel(channel);
    }

    /**
     * La URL con la que se abre la web: sin los valores de avisos que traiga un enlace y con los de
     * este móvil. El token va en el fragmento, que no llega a ningún servidor, y solo si la URL no
     * trae ya uno (la vuelta del acceso con Google lo usa).
     */
    static Uri decorate(Activity activity, Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme()) || !"porrapp.app".equals(uri.getHost())) {
            return uri;
        }
        Uri.Builder builder = uri.buildUpon().clearQuery();
        for (String name : uri.getQueryParameterNames()) {
            if (STATE_PARAM.equals(name)) continue;
            for (String value : uri.getQueryParameters(name)) builder.appendQueryParameter(name, value);
        }
        builder.appendQueryParameter(STATE_PARAM, state(activity));
        String fragment = uri.getEncodedFragment();
        if (fragment != null && fragment.startsWith(TOKEN_FRAGMENT)) fragment = null;
        String token = enabled(activity) ? token(activity) : null;
        if (fragment == null && token != null) fragment = TOKEN_FRAGMENT + token;
        // Sin codificar: la web busca «#avisos-token=…» tal cual.
        builder.encodedFragment(fragment);
        return builder.build();
    }
}
