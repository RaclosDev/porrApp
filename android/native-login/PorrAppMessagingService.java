package app.porrapp.twa;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * Muestra los avisos que el servidor envía por Firebase Cloud Messaging. Llevan el mismo JSON que los
 * avisos web ({@code title}, {@code body}, {@code url}, {@code tag} y, si el servidor quiere saber que
 * ha llegado, {@code receiptToken}), así que se pintan y se confirman igual que en
 * {@code frontend/public/sw-push.js}.
 *
 * <p>Este archivo vive en {@code android/native-login/} del repositorio: {@code apply.mjs} lo copia
 * al proyecto que genera Bubblewrap.
 */
public class PorrAppMessagingService extends FirebaseMessagingService {
    private static final String TAG = "PorrAppAvisos";
    private static final Pattern RECEIPT_TOKEN = Pattern.compile(
            "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
            Pattern.CASE_INSENSITIVE);

    @Override
    public void onNewToken(String token) {
        NativePush.saveToken(this, token);
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        // Consulta silenciosa del servidor: la web quiere saber si los avisos siguen activados.
        String probe = message.getData().get("estado");
        if (probe != null) {
            if (RECEIPT_TOKEN.matcher(probe).matches()) {
                post("/api/push/native-state",
                        "{\"probe\":\"" + probe + "\",\"enabled\":" + NativePush.enabled(this) + "}");
            }
            return;
        }
        String raw = message.getData().get("payload");
        if (raw == null) return;
        JSONObject data;
        try {
            data = new JSONObject(raw);
        } catch (Exception e) {
            Log.w(TAG, "Aviso con un formato que no se entiende");
            return;
        }
        String receipt = data.optString("receiptToken", "");
        boolean tracked = RECEIPT_TOKEN.matcher(receipt).matches();
        if (!NativePush.enabled(this)) return;

        NativePush.ensureChannel(this);
        String tag = tracked ? "delivery-" + receipt : data.optString("tag", "porrapp");
        Intent open = new Intent(Intent.ACTION_VIEW,
                Uri.parse(NativePush.ORIGIN + GoogleSignInActivity.safeReturnPath(data.optString("url", "/jornadas"))));
        open.setClass(this, LauncherActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pending = PendingIntent.getActivity(this, tag.hashCode(), open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String title = data.optString("title", "");
        String body = data.optString("body", "");
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, NativePush.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(title.isEmpty() ? "PorrApp" : title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                // Un reenvío actualiza la misma tarjeta sin volver a sonar.
                .setOnlyAlertOnce(tracked)
                .setContentIntent(pending);
        try {
            NotificationManagerCompat.from(this).notify(tag, 1, notification.build());
        } catch (SecurityException e) {
            Log.w(TAG, "Sin permiso para mostrar el aviso");
            return;
        }
        // Confirma al servidor que el aviso se ha mostrado, para que no lo reintente.
        if (tracked) post("/api/push/receipts", "{\"token\":\"" + receipt + "\"}");
    }

    private void post(String path, String json) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(NativePush.ORIGIN + path).openConnection();
            connection.setConnectTimeout(5_000);
            connection.setReadTimeout(5_000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
            connection.getResponseCode();
        } catch (Exception e) {
            // El servidor lo reintentará y la tarjeta se actualizará sin volver a sonar.
            Log.w(TAG, "No se pudo avisar al servidor");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
