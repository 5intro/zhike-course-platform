package org.courseplatform.exam;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.concurrent.TimeUnit;
import org.springframework.jdbc.core.JdbcTemplate;

final class ExamPostgresLockProbe {
    private ExamPostgresLockProbe() {}

    static int backendPid(Connection connection) throws SQLException {
        try (var statement = connection.createStatement(); var rows = statement.executeQuery("SELECT pg_backend_pid()")) {
            assertTrue(rows.next());
            return rows.getInt(1);
        }
    }

    static int waiterBlockedBy(JdbcTemplate sql, int blocker) throws InterruptedException {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        do {
            var waiters = sql.queryForList("""
                SELECT pid FROM pg_stat_activity
                WHERE datname = current_database() AND ? = ANY(pg_blocking_pids(pid))
                """, Integer.class, blocker);
            if (!waiters.isEmpty()) return waiters.getFirst();
            Thread.sleep(20);
        } while (System.nanoTime() < until);
        return fail("Expected a PostgreSQL backend to wait on " + blocker);
    }
}
