package inc.apex.capacitor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class SessionManagerTest {

    private class ManualClock(var nowMs: Long = 1_700_000_000_000L) {
        fun advance(deltaMs: Long) { nowMs += deltaMs }
    }

    /**
     * Tests use a manual scheduler that records pending timers and fires them
     * only when `fireDueAt(nowMs)` is invoked. Mirrors the approach used by
     * the TS + Swift session-manager tests.
     */
    private class ManualScheduler {
        data class Pending(val token: Any, val fireAt: Long, val cb: () -> Unit)

        private val pending = mutableListOf<Pending>()
        private var nextTokenId = 1
        val scheduler = Scheduler { delay, cb ->
            val token = "t${nextTokenId++}" as Any
            // `now` is captured from the ManualClock at enqueue time via a closure.
            pending.add(Pending(token, clock.nowMs + delay, cb))
            token
        }
        val canceller = ScheduleCanceller { token ->
            pending.removeAll { it.token == token }
        }
        lateinit var clock: ManualClock

        fun fireDueAt(nowMs: Long) {
            val due = pending.filter { it.fireAt <= nowMs }
            for (p in due) {
                pending.remove(p)
                p.cb()
            }
        }

        fun bindClock(c: ManualClock) { clock = c }
    }

    @Test
    fun `emits sessionStart on first activity`() {
        val starts = mutableListOf<String>()
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }

        val mgr = NativeSessionManager(
            timeoutMinutes = 30,
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onStart = { s -> starts.add(s.sessionId) },
        )
        mgr.recordActivity()
        assertEquals(1, starts.size)
    }

    @Test
    fun `does not emit on subsequent activity`() {
        var startCount = 0
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }

        val mgr = NativeSessionManager(
            timeoutMinutes = 30,
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onStart = { startCount++ },
        )
        mgr.recordActivity()
        clock.advance(60_000)
        mgr.recordActivity()
        clock.advance(60_000)
        mgr.recordActivity()
        assertEquals(1, startCount)
        assertEquals(3, mgr.getCurrent()?.eventCount)
    }

    @Test
    fun `preserves sessionId across activity`() {
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
        )
        val first = mgr.recordActivity()
        clock.advance(5 * 60_000)
        val second = mgr.recordActivity()
        assertEquals(first.sessionId, second.sessionId)
    }

    @Test
    fun `endSession clears current and fires onEnd with duration`() {
        var ended: SessionSnapshot? = null
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            timeoutMinutes = 30,
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onEnd = { s -> ended = s },
        )
        mgr.recordActivity()
        clock.advance(15 * 60 * 1000)
        mgr.endSession()

        assertNotNull(ended)
        assertEquals(15 * 60L, ended!!.durationSeconds)
        assertNull(mgr.getCurrent())
    }

    @Test
    fun `endSession is no-op when idle`() {
        var endCount = 0
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onEnd = { endCount++ },
        )
        mgr.endSession()
        assertEquals(0, endCount)
    }

    @Test
    fun `forceStart ends previous session`() {
        val starts = mutableListOf<String>()
        val ends = mutableListOf<String>()
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onStart = { starts.add(it.sessionId) },
            onEnd = { ends.add(it.sessionId) },
        )
        mgr.recordActivity()
        val firstId = starts.first()
        mgr.forceStart()

        assertEquals(listOf(firstId), ends)
        assertEquals(2, starts.size)
        assertNotEquals(starts[0], starts[1])
    }

    @Test
    fun `scheduled timeout fires onEnd`() {
        var ended: SessionSnapshot? = null
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            timeoutMinutes = 30,
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onEnd = { ended = it },
        )
        mgr.recordActivity()
        clock.advance(30 * 60 * 1000 + 1)
        sched.fireDueAt(clock.nowMs)
        assertNotNull(ended)
    }

    @Test
    fun `custom timeout honored`() {
        var ended: SessionSnapshot? = null
        val clock = ManualClock()
        val sched = ManualScheduler().also { it.bindClock(clock) }
        val mgr = NativeSessionManager(
            timeoutMinutes = 5,
            now = { clock.nowMs },
            scheduler = sched.scheduler,
            canceller = sched.canceller,
            onEnd = { ended = it },
        )
        mgr.recordActivity()
        clock.advance(5 * 60 * 1000 + 1)
        sched.fireDueAt(clock.nowMs)
        assertNotNull(ended)
    }
}
