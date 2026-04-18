package inc.apex.capacitor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class OfflineQueueTest {

    private lateinit var storage: InMemoryQueueStorage

    @Before
    fun setUp() {
        storage = InMemoryQueueStorage()
    }

    private fun event(id: String, type: String = "app_open"): NativeQueuedEvent =
        NativeQueuedEvent(
            id = id,
            payload = mapOf("type" to type),
            attempts = 0,
            enqueuedAtMs = 1_700_000_000_000L,
        )

    @Test
    fun `enqueue and size`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        q.enqueue(event("b"))
        assertEquals(2, q.size())
    }

    @Test
    fun `peek returns in order`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        q.enqueue(event("b"))
        q.enqueue(event("c"))

        val peeked = q.peek(10)
        assertEquals(listOf("a", "b", "c"), peeked.map { it.id })
    }

    @Test
    fun `peek with batchSize less than 1 returns empty`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        assertEquals(emptyList<NativeQueuedEvent>(), q.peek(0))
    }

    @Test
    fun `markSent removes matching ids`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        q.enqueue(event("b"))
        q.enqueue(event("c"))
        q.markSent(listOf("b"))
        assertEquals(listOf("a", "c"), q.peek(10).map { it.id })
    }

    @Test
    fun `markFailed increments attempts`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        q.enqueue(event("b"))
        q.markFailed(listOf("a"))

        val peeked = q.peek(10)
        assertEquals(1, peeked.first { it.id == "a" }.attempts)
        assertEquals(0, peeked.first { it.id == "b" }.attempts)
    }

    @Test
    fun `maxSize evicts oldest`() {
        val q = NativeOfflineQueue(storage, maxSize = 3)
        for (id in listOf("a", "b", "c", "d", "e")) {
            q.enqueue(event(id))
        }
        assertEquals(listOf("c", "d", "e"), q.peek(10).map { it.id })
    }

    @Test
    fun `oldestEventAtMs null when empty`() {
        val q = NativeOfflineQueue(storage)
        assertNull(q.oldestEventAtMs())
    }

    @Test
    fun `oldestEventAtMs returns first enqueued`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        val oldest = q.oldestEventAtMs()
        assertNotNull(oldest)
    }

    @Test
    fun `clear empties queue`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event("a"))
        q.enqueue(event("b"))
        q.clear()
        assertEquals(0, q.size())
    }

    @Test
    fun `persists across instance recreation`() {
        val q1 = NativeOfflineQueue(storage)
        q1.enqueue(event("a"))
        q1.enqueue(event("b"))

        val q2 = NativeOfflineQueue(storage)
        assertEquals(2, q2.size())
        assertEquals(listOf("a", "b"), q2.peek(10).map { it.id })
    }

    @Test(expected = IllegalArgumentException::class)
    fun `enqueue rejects empty id`() {
        val q = NativeOfflineQueue(storage)
        q.enqueue(event(""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun `zero maxSize rejected`() {
        NativeOfflineQueue(storage, maxSize = 0)
    }

    @Test
    fun `corrupted storage recovers to empty`() {
        storage.writeAll("not-json")
        val q = NativeOfflineQueue(storage)
        assertEquals(0, q.size())
        assertTrue(q.peek(10).isEmpty())
    }
}
