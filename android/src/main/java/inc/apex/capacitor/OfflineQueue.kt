package inc.apex.capacitor

import org.json.JSONArray
import org.json.JSONObject

/**
 * Durable event queue backed by a plain JSON file inside the app's internal
 * storage directory. File-based storage is pragmatic for our event scale
 * (a few hundred to low thousands of events max) — Room's migration machinery
 * is overkill.
 *
 * Thread-safe via an intrinsic lock. The JS-side queue is the source of truth;
 * this native queue exists so events survive the app being killed while the
 * JS runtime is frozen.
 *
 * Pure-Kotlin-plus-org.json — runs under JUnit with a FileStorage abstraction
 * that tests can swap for in-memory without any Android runtime.
 */
data class NativeQueuedEvent(
    val id: String,
    val payload: Map<String, Any?>,
    val attempts: Int,
    val enqueuedAtMs: Long,
)

interface QueueStorage {
    fun readAll(): String?
    fun writeAll(contents: String)
}

class NativeOfflineQueue(
    private val storage: QueueStorage,
    private val maxSize: Int = 1000,
) {
    init {
        require(maxSize >= 1) { "maxSize must be >= 1, got $maxSize" }
    }

    private val lock = Any()

    fun enqueue(event: NativeQueuedEvent) {
        require(event.id.isNotEmpty()) { "event.id is required" }
        synchronized(lock) {
            val events = readLocked().toMutableList()
            events.add(event)
            if (events.size > maxSize) {
                val overflow = events.size - maxSize
                events.subList(0, overflow).clear()
            }
            writeLocked(events)
        }
    }

    fun peek(batchSize: Int): List<NativeQueuedEvent> {
        if (batchSize < 1) return emptyList()
        return synchronized(lock) {
            readLocked().take(batchSize)
        }
    }

    fun markSent(ids: List<String>) {
        if (ids.isEmpty()) return
        synchronized(lock) {
            val idSet = ids.toSet()
            val kept = readLocked().filterNot { idSet.contains(it.id) }
            writeLocked(kept)
        }
    }

    fun markFailed(ids: List<String>) {
        if (ids.isEmpty()) return
        synchronized(lock) {
            val idSet = ids.toSet()
            val next = readLocked().map {
                if (idSet.contains(it.id)) it.copy(attempts = it.attempts + 1) else it
            }
            writeLocked(next)
        }
    }

    fun size(): Int = synchronized(lock) { readLocked().size }

    fun oldestEventAtMs(): Long? = synchronized(lock) {
        readLocked().firstOrNull()?.enqueuedAtMs
    }

    fun clear() = synchronized(lock) { writeLocked(emptyList()) }

    // ── Serialization ──────────────────────────────────────────────

    private fun readLocked(): List<NativeQueuedEvent> {
        val raw = storage.readAll() ?: return emptyList()
        if (raw.isBlank()) return emptyList()
        return try {
            val array = JSONArray(raw)
            val result = mutableListOf<NativeQueuedEvent>()
            for (i in 0 until array.length()) {
                val obj = array.getJSONObject(i)
                val payloadObj = obj.optJSONObject("payload")
                val payload = payloadObj?.let { jsonObjectToMap(it) } ?: emptyMap()
                result.add(
                    NativeQueuedEvent(
                        id = obj.getString("id"),
                        payload = payload,
                        attempts = obj.optInt("attempts", 0),
                        enqueuedAtMs = obj.optLong("enqueuedAtMs", 0L),
                    )
                )
            }
            result
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun writeLocked(events: List<NativeQueuedEvent>) {
        val array = JSONArray()
        for (ev in events) {
            val obj = JSONObject()
            obj.put("id", ev.id)
            obj.put("attempts", ev.attempts)
            obj.put("enqueuedAtMs", ev.enqueuedAtMs)
            obj.put("payload", JSONObject(ev.payload))
            array.put(obj)
        }
        storage.writeAll(array.toString())
    }

    private fun jsonObjectToMap(obj: JSONObject): Map<String, Any?> {
        val result = mutableMapOf<String, Any?>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            result[key] = obj.opt(key)
        }
        return result
    }
}

/**
 * In-memory storage backend for tests.
 */
class InMemoryQueueStorage : QueueStorage {
    private var contents: String? = null

    override fun readAll(): String? = contents
    override fun writeAll(contents: String) {
        this.contents = contents
    }
}
