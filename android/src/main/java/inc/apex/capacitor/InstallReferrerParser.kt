package inc.apex.capacitor

/**
 * Parses Play Install Referrer strings into a map of click-ID claims.
 *
 * Android's Play Install Referrer API returns a URL-encoded key=value&... string
 * that carries the ad-network click IDs used for attribution. We extract the
 * fields the server expects (gclid, fbclid, ttclid, msclkid, li_fat_id, wbraid,
 * gbraid, and utm_* parameters) and surface them as a typed Kotlin map.
 *
 * This is the single most important piece of Android attribution — without it,
 * all paid installs appear as organic and ROAS is meaningless.
 *
 * Pure-logic Kotlin: no Android runtime imports so it runs under plain JUnit.
 */
object InstallReferrerParser {

    /** Known click-ID keys we always surface at the top level of the result. */
    private val KNOWN_CLICK_IDS = setOf(
        "gclid",
        "fbclid",
        "ttclid",       // TikTok
        "msclkid",      // Microsoft / Bing Ads
        "li_fat_id",    // LinkedIn
        "wbraid",       // Google App Campaigns web-to-app
        "gbraid",       // Google App Campaigns app-to-app
        "epik",         // Pinterest
        "rdt_cid",      // Reddit
        "twclid"        // Twitter / X
    )

    private val KNOWN_UTM_KEYS = setOf(
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content"
    )

    /** Parsed referrer claims — populated fields + any extras the ad network sent. */
    data class Claims(
        val raw: String,
        val clickIds: Map<String, String>,
        val utm: Map<String, String>,
        val other: Map<String, String>
    ) {
        /** Convenience for the most common access pattern. */
        fun hasAnyClickId(): Boolean = clickIds.isNotEmpty()
        fun hasAnyAttribution(): Boolean = clickIds.isNotEmpty() || utm.isNotEmpty()
    }

    /**
     * Parse a raw referrer string into structured claims. An empty or null
     * input returns an empty Claims object — the install is treated as organic.
     */
    fun parse(raw: String?): Claims {
        val safeRaw = raw?.trim().orEmpty()
        if (safeRaw.isEmpty()) {
            return Claims(raw = "", clickIds = emptyMap(), utm = emptyMap(), other = emptyMap())
        }

        val clicks = mutableMapOf<String, String>()
        val utm = mutableMapOf<String, String>()
        val other = mutableMapOf<String, String>()

        for (pair in splitPairs(safeRaw)) {
            val key = pair.first.lowercase()
            val value = pair.second
            if (value.isEmpty()) continue

            when {
                KNOWN_CLICK_IDS.contains(key) -> clicks[key] = value
                KNOWN_UTM_KEYS.contains(key) -> utm[key] = value
                else -> other[key] = value
            }
        }

        return Claims(raw = safeRaw, clickIds = clicks, utm = utm, other = other)
    }

    private fun splitPairs(raw: String): List<Pair<String, String>> {
        val decoded = urlDecode(raw)
        return decoded.split("&")
            .mapNotNull { segment ->
                val idx = segment.indexOf('=')
                if (idx <= 0) return@mapNotNull null
                val k = segment.substring(0, idx)
                val v = segment.substring(idx + 1)
                if (k.isBlank()) return@mapNotNull null
                urlDecode(k) to urlDecode(v)
            }
    }

    /**
     * Decode percent-encoded strings and `+` as space. We implement this
     * manually rather than using `URLDecoder` to keep the class dependency-free
     * for JUnit tests.
     */
    internal fun urlDecode(value: String): String {
        if (value.isEmpty()) return value
        val sb = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            val c = value[i]
            when {
                c == '+' -> sb.append(' ')
                c == '%' && i + 2 < value.length -> {
                    val hex = value.substring(i + 1, i + 3)
                    val byte = hex.toIntOrNull(16)
                    if (byte != null) {
                        sb.append(byte.toChar())
                        i += 2
                    } else {
                        sb.append(c)
                    }
                }
                else -> sb.append(c)
            }
            i++
        }
        return sb.toString()
    }
}
