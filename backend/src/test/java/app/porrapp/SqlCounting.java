package app.porrapp;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;

import javax.sql.DataSource;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Cuenta lo que el servidor manda de verdad a PostgreSQL: cada ejecución de una sentencia es un viaje a la
 * base, y un lote de JDBC ({@code executeBatch}) es un solo viaje por muchas filas. Se envuelve el
 * {@link DataSource}, así que cuenta igual el SQL de Hibernate que el nativo, y no depende de las estadísticas
 * de Hibernate (que cuentan sentencias preparadas, no ejecutadas).
 * <p>
 * Uso: {@code @Import(SqlCounting.class)} y {@code @Autowired SqlCounting.Counter sql;}; {@code sql.reset()} antes
 * de la operación y {@code sql.snapshot()} después.
 */
@TestConfiguration(proxyBeanMethods = false)
public class SqlCounting {

    /** Lo ejecutado desde el último {@code reset()}. */
    public record Snapshot(long roundTrips, long batches, long batchedRows, Map<String, Long> byKind) {
        /** Viajes a la base de datos de un tipo ({@code select}, {@code insert}, {@code update}, {@code delete}). */
        public long of(String kind) {
            return byKind.getOrDefault(kind, 0L);
        }

        @Override
        public String toString() {
            return roundTrips + " viajes (" + byKind + "; " + batches + " lotes con " + batchedRows + " filas)";
        }
    }

    public static final class Counter {
        private final AtomicLong roundTrips = new AtomicLong();
        private final AtomicLong batches = new AtomicLong();
        private final AtomicLong batchedRows = new AtomicLong();
        private final Map<String, AtomicLong> byKind = new ConcurrentHashMap<>();
        private volatile boolean enabled;
        /** Solo cuenta lo que ejecuta quien mide: una tarea de fondo que coincida no es de la operación medida. */
        private volatile Thread measuring;

        public void reset() {
            roundTrips.set(0);
            batches.set(0);
            batchedRows.set(0);
            byKind.clear();
            measuring = Thread.currentThread();
            enabled = true;
        }

        public Snapshot snapshot() {
            enabled = false;
            Map<String, Long> kinds = new TreeMap<>();
            byKind.forEach((kind, count) -> kinds.put(kind, count.get()));
            return new Snapshot(roundTrips.get(), batches.get(), batchedRows.get(), kinds);
        }

        private void executed(String sql, long rows, boolean batch) {
            if (!enabled || Thread.currentThread() != measuring) return;
            roundTrips.incrementAndGet();
            if (batch) {
                batches.incrementAndGet();
                batchedRows.addAndGet(rows);
            }
            byKind.computeIfAbsent(kind(sql), key -> new AtomicLong()).incrementAndGet();
        }

        private static String kind(String sql) {
            String head = sql == null ? "" : sql.stripLeading().toLowerCase(Locale.ROOT);
            for (String kind : new String[]{"select", "insert", "update", "delete", "with"}) {
                if (head.startsWith(kind)) return "with".equals(kind) ? "select" : kind;
            }
            return "otro";
        }
    }

    @Bean
    Counter sqlCounter() {
        return new Counter();
    }

    @Bean
    static BeanPostProcessor sqlCountingDataSource(org.springframework.beans.factory.ObjectProvider<Counter> counter) {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String beanName) {
                if (!(bean instanceof DataSource dataSource) || Proxy.isProxyClass(bean.getClass())) return bean;
                return Proxy.newProxyInstance(DataSource.class.getClassLoader(), new Class<?>[]{DataSource.class},
                        (proxy, method, args) -> {
                            Object result = call(dataSource, method, args);
                            return method.getName().equals("getConnection") && result instanceof Connection connection
                                    ? connection(connection, counter.getObject()) : result;
                        });
            }
        };
    }

    private static Connection connection(Connection connection, Counter counter) {
        return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(), new Class<?>[]{Connection.class},
                (proxy, method, args) -> {
                    Object result = call(connection, method, args);
                    if (result instanceof PreparedStatement statement && method.getName().equals("prepareStatement")) {
                        return statement(statement, (String) args[0], counter);
                    }
                    if (result instanceof Statement statement && method.getName().equals("createStatement")) {
                        return plain(statement, counter);
                    }
                    return result;
                });
    }

    private static PreparedStatement statement(PreparedStatement statement, String sql, Counter counter) {
        long[] pending = {0};
        return (PreparedStatement) Proxy.newProxyInstance(PreparedStatement.class.getClassLoader(),
                new Class<?>[]{PreparedStatement.class}, (proxy, method, args) -> {
                    String name = method.getName();
                    if (name.equals("addBatch") && (args == null || args.length == 0)) pending[0]++;
                    Object result = call(statement, method, args);
                    if (name.equals("executeBatch") || name.equals("executeLargeBatch")) {
                        counter.executed(sql, pending[0], true);
                        pending[0] = 0;
                    } else if ((name.equals("execute") || name.equals("executeQuery") || name.equals("executeUpdate")
                            || name.equals("executeLargeUpdate")) && (args == null || args.length == 0)) {
                        counter.executed(sql, 1, false);
                    }
                    return result;
                });
    }

    private static Statement plain(Statement statement, Counter counter) {
        return (Statement) Proxy.newProxyInstance(Statement.class.getClassLoader(), new Class<?>[]{Statement.class},
                (proxy, method, args) -> {
                    Object result = call(statement, method, args);
                    if (method.getName().startsWith("execute") && args != null && args.length > 0
                            && args[0] instanceof String sql) {
                        counter.executed(sql, 1, false);
                    }
                    return result;
                });
    }

    private static Object call(Object target, Method method, Object[] args) throws Throwable {
        try {
            return method.invoke(target, args);
        } catch (InvocationTargetException e) {
            throw e.getCause();
        }
    }
}
