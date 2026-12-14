package app.porrapp;

import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;

/**
 * Gestor de transacciones sin base de datos que cuenta las transacciones abiertas, confirmadas y deshechas.
 * Con él, un doble puede preguntar a {@code TransactionSynchronizationManager.isActualTransactionActive()}
 * para comprobar si una llamada ocurre dentro de una transacción.
 */
public class TrackingTransactionManager extends AbstractPlatformTransactionManager {

    public int begun;
    public int committed;
    public int rolledBack;

    @Override
    protected Object doGetTransaction() {
        return new Object();
    }

    @Override
    protected void doBegin(Object transaction, TransactionDefinition definition) {
        begun++;
    }

    @Override
    protected void doCommit(DefaultTransactionStatus status) {
        committed++;
    }

    @Override
    protected void doRollback(DefaultTransactionStatus status) {
        rolledBack++;
    }
}
