package app.porrapp.twa;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

import java.util.concurrent.TimeUnit;

/**
 * Renueva el token de avisos una vez al mes aunque la app no se abra.
 *
 * <p>Quien no abre la app es justo quien depende de los avisos. Si en ese tiempo Google le cambia el
 * token o lo da por caducado, nada se lo cuenta al servidor hasta que la abra, y mientras no le
 * llega nada. Este trabajo pide a Firebase el token de ahora y hace lo mismo que el arranque de la
 * app (ver {@link NativePush#keepTokenCurrent}). Es lo que recomienda Firebase para las apps que
 * pasan tiempo sin abrirse.
 *
 * <p>Este archivo vive en {@code android/native-login/} del repositorio: {@code apply.mjs} lo copia
 * al proyecto que genera Bubblewrap.
 */
public class TokenRefreshJob extends JobService {
    private static final String TAG = "PorrAppAvisos";
    private static final int JOB_ID = 4101;
    private static final long EVERY_MS = TimeUnit.DAYS.toMillis(30);

    /** Deja programada la renovación; si ya lo estaba, no la toca (reprogramarla reiniciaría el mes). */
    static void schedule(Context context) {
        try {
            JobScheduler scheduler = context.getSystemService(JobScheduler.class);
            if (scheduler == null || scheduler.getPendingJob(JOB_ID) != null) return;
            scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, TokenRefreshJob.class))
                    .setPeriodic(EVERY_MS)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    // Sobrevive a un reinicio del móvil (permiso RECEIVE_BOOT_COMPLETED).
                    .setPersisted(true)
                    .build());
        } catch (RuntimeException e) {
            Log.w(TAG, "No se pudo programar la renovación del token", e);
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Context app = getApplicationContext();
        if (!NativePush.enabled(app)) return false;
        new Thread(() -> {
            try {
                NativePush.fetchTokenNow(app);
                NativePush.keepTokenCurrent(app);
            } catch (RuntimeException e) {
                Log.w(TAG, "No se pudo renovar el token", e);
            } finally {
                jobFinished(params, false);
            }
        }, "porrapp-avisos-mensual").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        // Se queda para la siguiente vez: no hay nada a medias que guardar.
        return false;
    }
}
