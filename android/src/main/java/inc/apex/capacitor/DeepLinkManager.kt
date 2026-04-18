package inc.apex.capacitor

/**
 * Retains the URL that opened the app (App Link or custom scheme) and
 * forwards warm-start URLs to a registered handler. Mirrors the iOS
 * DeepLinkManager — same shape, pure Kotlin for testability.
 */
class DeepLinkManager {
    private var initialUrl: String? = null
    private var warmHandler: ((String) -> Unit)? = null
    private val lock = Any()

    fun setInitialUrl(url: String) {
        synchronized(lock) {
            if (initialUrl == null) initialUrl = url
        }
    }

    /** One-shot: returns stored URL and clears it. */
    fun consumeInitialUrl(): String? {
        return synchronized(lock) {
            val url = initialUrl
            initialUrl = null
            url
        }
    }

    /** Register / replace the handler that receives warm-start URLs. */
    fun setWarmLinkHandler(handler: (String) -> Unit) {
        synchronized(lock) { warmHandler = handler }
    }

    fun deliverWarmLink(url: String) {
        synchronized(lock) { warmHandler?.invoke(url) }
    }

    companion object {
        /** Is this a sensible deep link? Reject `file://` and empty schemes. */
        fun isValidDeepLink(url: String): Boolean {
            if (url.isBlank()) return false
            val schemeEnd = url.indexOf(":")
            if (schemeEnd <= 0) return false
            val scheme = url.substring(0, schemeEnd).lowercase()
            return scheme.isNotEmpty() && scheme != "file"
        }
    }
}
