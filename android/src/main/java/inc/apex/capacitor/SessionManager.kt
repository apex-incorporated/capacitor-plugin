package inc.apex.capacitor

import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Native Android session manager. Mirrors the TS and Swift session managers —
 * a session starts on the first activity and ends after `timeoutMinutes` of
 * inactivity (default 30). The JS bridge also runs a session manager; this
 * native copy catches background-state transitions that JS timers can't
 * observe after Doze / App Standby kicks in.
 *
 * Pure Kotlin — injectable clock + scheduler keep unit tests deterministic.
 */
data class SessionSnapshot(
    val sessionId: String,
    val startedAtMs: Long,
    var lastActivityMs: Long,
    var eventCount: Int,
    var endedAtMs: Long? = null,
    var durationSeconds: Long? = null,
)

fun interface Scheduler {
    /** Schedule a one-shot callback after `delayMs`, returns a cancel token. */
    fun schedule(delayMs: Long, callback: () -> Unit): Any

    companion object {
        /** Default implementation — no-op scheduler used as a fallback in tests. */
        val Noop: Scheduler = Scheduler { _, _ -> Any() }
    }
}

fun interface ScheduleCanceller {
    fun cancel(token: Any)

    companion object {
        val Noop: ScheduleCanceller = ScheduleCanceller { _ -> }
    }
}

class NativeSessionManager(
    private val timeoutMinutes: Int = 30,
    private val now: () -> Long = { System.currentTimeMillis() },
    private val scheduler: Scheduler = Scheduler.Noop,
    private val canceller: ScheduleCanceller = ScheduleCanceller.Noop,
    private val onStart: ((SessionSnapshot) -> Unit)? = null,
    private val onEnd: ((SessionSnapshot) -> Unit)? = null,
) {
    private val timeoutMs: Long = TimeUnit.MINUTES.toMillis(timeoutMinutes.toLong())
    private var current: SessionSnapshot? = null
    private var cancelToken: Any? = null
    private val lock = Any()

    fun recordActivity(): SessionSnapshot {
        synchronized(lock) {
            val nowMs = now()
            if (current == null) {
                val snapshot = SessionSnapshot(
                    sessionId = UUID.randomUUID().toString().lowercase(),
                    startedAtMs = nowMs,
                    lastActivityMs = nowMs,
                    eventCount = 1,
                )
                current = snapshot
                onStart?.invoke(snapshot.copy())
            } else {
                current!!.lastActivityMs = nowMs
                current!!.eventCount++
            }
            rescheduleTimeoutLocked()
            return current!!.copy()
        }
    }

    fun endSession() {
        synchronized(lock) {
            endLocked()
        }
    }

    fun forceStart(): SessionSnapshot {
        synchronized(lock) { endLocked() }
        return recordActivity()
    }

    fun getCurrent(): SessionSnapshot? = synchronized(lock) { current?.copy() }

    private fun rescheduleTimeoutLocked() {
        cancelToken?.let { canceller.cancel(it) }
        cancelToken = scheduler.schedule(timeoutMs) {
            synchronized(lock) { endLocked() }
        }
    }

    private fun endLocked() {
        val snapshot = current ?: return
        cancelToken?.let { canceller.cancel(it) }
        cancelToken = null

        val nowMs = now()
        snapshot.endedAtMs = nowMs
        snapshot.durationSeconds = maxOf(0L, (nowMs - snapshot.startedAtMs) / 1000L)

        onEnd?.invoke(snapshot.copy())
        current = null
    }
}
