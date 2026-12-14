package app.porrapp.util;

import java.io.IOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandler;
import java.net.http.HttpResponse.BodySubscriber;
import java.net.http.HttpTimeoutException;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Límite de tiempo total para las llamadas de {@code java.net.http}.
 * <p>
 * {@code HttpRequest.timeout()} solo acota la espera de las cabeceras: un servidor que contesta las
 * cabeceras y luego se calla (o gotea el cuerpo) deja la llamada colgada minutos. Aquí el mismo tiempo
 * que ya fija cada llamada se cuenta desde que sale la petición hasta que llega el último byte del
 * cuerpo; si se agota, se cancela la lectura (se cierra la conexión) y la llamada falla con
 * {@link HttpTimeoutException}, que es un {@link IOException} como los que ya trata cada llamadora.
 * </p>
 * Para el caso normal no cambia nada: la respuesta llega entera mucho antes del tiempo de la petición.
 */
public final class BoundedHttp {

    /** Si la petición no fija tiempo, la respuesta completa tiene como mucho este. */
    static final Duration DEFAULT_TOTAL = Duration.ofSeconds(30);

    private static final ScheduledThreadPoolExecutor TIMER = timer();

    private BoundedHttp() {
    }

    private static ScheduledThreadPoolExecutor timer() {
        ScheduledThreadPoolExecutor executor = new ScheduledThreadPoolExecutor(1, runnable -> {
            Thread thread = new Thread(runnable, "http-total-timeout");
            thread.setDaemon(true);
            return thread;
        });
        executor.setRemoveOnCancelPolicy(true);
        return executor;
    }

    /** Como {@link HttpClient#send}, con el tiempo de la petición como límite de la respuesta completa. */
    public static <T> HttpResponse<T> send(HttpClient client, HttpRequest request, BodyHandler<T> handler)
            throws IOException, InterruptedException {
        return client.send(request, within(request, handler));
    }

    /** Manejador que corta la lectura al cumplirse el tiempo de la petición (para {@code sendAsync}). */
    public static <T> BodyHandler<T> within(HttpRequest request, BodyHandler<T> handler) {
        return within(request.timeout().orElse(DEFAULT_TOTAL), handler);
    }

    /** Manejador que corta la lectura {@code total} después de crearse (es decir, de enviar la petición). */
    public static <T> BodyHandler<T> within(Duration total, BodyHandler<T> handler) {
        long deadline = System.nanoTime() + total.toNanos();
        return info -> new DeadlineSubscriber<>(handler.apply(info), deadline, total);
    }

    private static final class DeadlineSubscriber<T> implements BodySubscriber<T> {

        private final BodySubscriber<T> inner;
        private final long deadline;
        private final Duration total;
        private final CompletableFuture<T> body = new CompletableFuture<>();
        private volatile Flow.Subscription subscription;
        private volatile ScheduledFuture<?> timer;

        DeadlineSubscriber(BodySubscriber<T> inner, long deadline, Duration total) {
            this.inner = inner;
            this.deadline = deadline;
            this.total = total;
            inner.getBody().whenComplete((value, error) -> {
                if (error != null) body.completeExceptionally(error);
                else body.complete(value);
            });
        }

        @Override
        public CompletionStage<T> getBody() {
            return body;
        }

        @Override
        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            inner.onSubscribe(subscription);
            long remaining = deadline - System.nanoTime();
            if (remaining <= 0) {
                expire();
            } else {
                timer = TIMER.schedule(this::expire, remaining, TimeUnit.NANOSECONDS);
                if (body.isDone()) timer.cancel(false);
            }
        }

        @Override
        public void onNext(List<ByteBuffer> item) {
            inner.onNext(item);
        }

        @Override
        public void onError(Throwable throwable) {
            cancelTimer();
            inner.onError(throwable);
        }

        @Override
        public void onComplete() {
            cancelTimer();
            inner.onComplete();
        }

        private void expire() {
            if (body.completeExceptionally(new HttpTimeoutException(
                    "La respuesta no llegó entera en " + total.toMillis() + " ms"))) {
                Flow.Subscription current = subscription;
                if (current != null) current.cancel();
            }
        }

        private void cancelTimer() {
            ScheduledFuture<?> current = timer;
            if (current != null) current.cancel(false);
        }
    }
}
