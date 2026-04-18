package inc.apex.capacitor

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.ads.identifier.AdvertisingIdClient
import java.io.File
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * Capacitor plugin entry point for Android. Orchestrates the pure-Kotlin
 * logic classes (SessionManager, OfflineQueue, DeepLinkManager, InstallReferrerParser)
 * and exposes them to the JS side via Capacitor's PluginCall bridge.
 *
 * Tests that don't need the Capacitor runtime live in the test/ folder and
 * target the pure-logic classes directly. This class is verified via Android
 * instrumentation tests on a real device or emulator.
 */
@CapacitorPlugin(name = "ApexCapacitorPlugin")
class ApexCapacitorPlugin : Plugin() {

    private val deepLinks = DeepLinkManager()
    private val sessionManager by lazy {
        NativeSessionManager(
            onStart = { snapshot ->
                val data = JSObject().put("sessionId", snapshot.sessionId)
                notifyListeners("sessionStart", data)
            },
            onEnd = { snapshot ->
                val data = JSObject()
                    .put("sessionId", snapshot.sessionId)
                    .put("durationSeconds", snapshot.durationSeconds ?: 0)
                notifyListeners("sessionEnd", data)
            }
        )
    }

    private var offlineQueue: NativeOfflineQueue? = null
    private var prefs: SharedPreferences? = null
    private var visitorId: String = ""
    private var testMode: Boolean = false
    private var debug: Boolean = false
    private var lastInstallReferrer: String? = null

    override fun load() {
        val ctx = context
        prefs = ctx.getSharedPreferences("apex-capacitor", Context.MODE_PRIVATE)
        visitorId = prefs?.getString("visitorId", null)
            ?: UUID.randomUUID().toString().lowercase().also {
                prefs?.edit()?.putString("visitorId", it)?.apply()
            }

        deepLinks.setWarmLinkHandler { url ->
            val data = JSObject().put("url", url)
            notifyListeners("deepLink", data)
        }

        // Capture the intent that opened the activity, if any.
        activity.intent?.data?.toString()?.let { url ->
            if (DeepLinkManager.isValidDeepLink(url)) {
                deepLinks.setInitialUrl(url)
            }
        }
    }

    @PluginMethod
    fun initialize(call: PluginCall) {
        val projectKey = call.getString("projectKey")
        if (projectKey.isNullOrEmpty()) {
            call.reject("projectKey is required")
            return
        }
        testMode = call.getBoolean("testMode", false) ?: false
        debug = call.getBoolean("debug", false) ?: false
        val maxSize = call.getInt("offlineQueueMaxSize") ?: 1000

        val queueFile = File(context.filesDir, "apex-capacitor/events.json")
        queueFile.parentFile?.mkdirs()
        val storage = FileQueueStorage(queueFile)
        offlineQueue = NativeOfflineQueue(storage, maxSize = maxSize)

        // Fire-and-forget install referrer retrieval on init.
        fetchInstallReferrer()

        call.resolve()
    }

    // ── ATT ───────────────────────────────────────────────────────────
    @PluginMethod
    fun requestTrackingAuthorization(call: PluginCall) {
        // Android has no equivalent of ATT — tracking is governed by the
        // system-level Ads Personalization toggle (surfaced via AdvertisingIdClient).
        val data = JSObject().put("status", "authorized")
        call.resolve(data)
    }

    @PluginMethod
    fun getTrackingStatus(call: PluginCall) {
        val data = JSObject().put("status", "authorized")
        call.resolve(data)
    }

    // ── Identifiers ───────────────────────────────────────────────────
    @PluginMethod
    fun getAdvertisingId(call: PluginCall) {
        Thread {
            try {
                val info = AdvertisingIdClient.getAdvertisingIdInfo(context)
                val data = JSObject()
                if (info.isLimitAdTrackingEnabled || info.id.isNullOrEmpty()) {
                    val androidId = Settings.Secure.getString(
                        context.contentResolver,
                        Settings.Secure.ANDROID_ID
                    )
                    data.put("id", androidId)
                    data.put("fallback", "android_id")
                } else {
                    data.put("id", info.id)
                    data.put("fallback", null as String?)
                }
                call.resolve(data)
            } catch (e: Exception) {
                val data = JSObject().put("id", null as String?).put("fallback", null as String?)
                call.resolve(data)
            }
        }.start()
    }

    @PluginMethod
    fun getInstallReferrer(call: PluginCall) {
        val data = JSObject().put("referrer", lastInstallReferrer ?: JSONull())
        call.resolve(data)
    }

    @PluginMethod
    fun getVisitorId(call: PluginCall) {
        call.resolve(JSObject().put("visitorId", visitorId))
    }

    @PluginMethod
    fun setVisitorId(call: PluginCall) {
        val id = call.getString("visitorId")
        if (id.isNullOrEmpty()) {
            call.reject("visitorId is required")
            return
        }
        visitorId = id
        prefs?.edit()?.putString("visitorId", id)?.apply()
        call.resolve()
    }

    // ── SKAN (iOS-only) ───────────────────────────────────────────────
    @PluginMethod
    fun updateConversionValue(call: PluginCall) {
        // No-op on Android.
        call.resolve()
    }

    // ── Deep Links ────────────────────────────────────────────────────
    @PluginMethod
    fun getInitialDeepLink(call: PluginCall) {
        val url = deepLinks.consumeInitialUrl()
        val data = JSObject().put("url", url ?: JSONull())
        call.resolve(data)
    }

    // ── Device Info ───────────────────────────────────────────────────
    @PluginMethod
    fun getDeviceInfo(call: PluginCall) {
        val appVersion = try {
            val pm = context.packageManager
            val pi = pm.getPackageInfo(context.packageName, 0)
            pi.versionName ?: "0.0.0"
        } catch (_: Exception) {
            "0.0.0"
        }

        val locale = Locale.getDefault()
        val localeTag = "${locale.language}-${locale.country}"
        val data = JSObject()
            .put("platform", "android")
            .put("osVersion", Build.VERSION.RELEASE)
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            .put("appVersion", appVersion)
            .put("bundleId", context.packageName)
            .put("timezone", TimeZone.getDefault().id)
            .put("locale", localeTag)
        call.resolve(data)
    }

    // ── Sessions ──────────────────────────────────────────────────────
    @PluginMethod
    fun startSession(call: PluginCall) {
        val snapshot = sessionManager.forceStart()
        call.resolve(JSObject().put("sessionId", snapshot.sessionId))
    }

    @PluginMethod
    fun endSession(call: PluginCall) {
        sessionManager.endSession()
        call.resolve()
    }

    @PluginMethod
    fun getCurrentSession(call: PluginCall) {
        val current = sessionManager.getCurrent()
        val data = JSObject()
            .put("sessionId", current?.sessionId ?: JSONull())
            .put(
                "startedAt",
                current?.startedAtMs?.let { java.time.Instant.ofEpochMilli(it).toString() }
                    ?: JSONull()
            )
        call.resolve(data)
    }

    // ── Events / Queue ────────────────────────────────────────────────
    @PluginMethod
    fun track(call: PluginCall) {
        val queue = offlineQueue
        if (queue == null) {
            call.reject("Plugin not initialized — call initialize() first")
            return
        }
        val id = call.getString("id") ?: UUID.randomUUID().toString().lowercase()
        val payload = mutableMapOf<String, Any?>()
        call.data.keys().forEach { key -> payload[key] = call.data.opt(key) }

        val event = NativeQueuedEvent(
            id = id,
            payload = payload,
            attempts = 0,
            enqueuedAtMs = System.currentTimeMillis(),
        )
        try {
            queue.enqueue(event)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to enqueue event: ${e.message}")
        }
    }

    @PluginMethod
    fun getQueueSize(call: PluginCall) {
        val queue = offlineQueue
        if (queue == null) {
            call.resolve(JSObject().put("count", 0).put("oldestEventAt", JSONull()))
            return
        }
        val oldest = queue.oldestEventAtMs()
            ?.let { java.time.Instant.ofEpochMilli(it).toString() }
        val data = JSObject()
            .put("count", queue.size())
            .put("oldestEventAt", oldest ?: JSONull())
        call.resolve(data)
    }

    @PluginMethod
    fun flushQueue(call: PluginCall) {
        val queue = offlineQueue
        val data = JSObject()
            .put("flushed", 0)
            .put("remaining", queue?.size() ?: 0)
        call.resolve(data)
    }

    @PluginMethod
    fun setTestMode(call: PluginCall) {
        testMode = call.getBoolean("enabled", false) ?: false
        call.resolve()
    }

    // ── Internal ──────────────────────────────────────────────────────

    private fun fetchInstallReferrer() {
        val client = InstallReferrerClient.newBuilder(context).build()
        client.startConnection(object : InstallReferrerStateListener {
            override fun onInstallReferrerSetupFinished(responseCode: Int) {
                try {
                    if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                        val details = client.installReferrer
                        lastInstallReferrer = details.installReferrer
                    }
                } catch (_: Exception) {
                    // ignore
                } finally {
                    try {
                        client.endConnection()
                    } catch (_: Exception) { }
                }
            }

            override fun onInstallReferrerServiceDisconnected() { }
        })
    }
}

/**
 * File-based QueueStorage used by the plugin in production. Tests swap
 * InMemoryQueueStorage in its place.
 */
private class FileQueueStorage(private val file: File) : QueueStorage {
    override fun readAll(): String? =
        if (file.exists()) file.readText() else null

    override fun writeAll(contents: String) {
        file.writeText(contents)
    }
}

/** Sentinel for passing JSON null to Capacitor's JSObject helpers. */
private object JSONull {
    override fun toString(): String = "null"
}
