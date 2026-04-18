package inc.apex.capacitor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InstallReferrerParserTest {

    @Test
    fun `empty input returns empty claims`() {
        val claims = InstallReferrerParser.parse("")
        assertTrue(claims.clickIds.isEmpty())
        assertTrue(claims.utm.isEmpty())
        assertTrue(claims.other.isEmpty())
        assertFalse(claims.hasAnyAttribution())
    }

    @Test
    fun `null input returns empty claims`() {
        val claims = InstallReferrerParser.parse(null)
        assertFalse(claims.hasAnyAttribution())
    }

    @Test
    fun `parses gclid click id`() {
        val claims = InstallReferrerParser.parse("utm_source=google&gclid=abc123")
        assertEquals("abc123", claims.clickIds["gclid"])
        assertEquals("google", claims.utm["utm_source"])
    }

    @Test
    fun `parses fbclid click id`() {
        val claims = InstallReferrerParser.parse("fbclid=fb_abc&utm_source=facebook")
        assertEquals("fb_abc", claims.clickIds["fbclid"])
        assertEquals("facebook", claims.utm["utm_source"])
    }

    @Test
    fun `parses all 10 known click id types`() {
        val parts = listOf(
            "gclid" to "g123",
            "fbclid" to "f456",
            "ttclid" to "t789",
            "msclkid" to "m001",
            "li_fat_id" to "l002",
            "wbraid" to "w003",
            "gbraid" to "gb004",
            "epik" to "e005",
            "rdt_cid" to "r006",
            "twclid" to "tw007",
        )
        val raw = parts.joinToString("&") { "${it.first}=${it.second}" }
        val claims = InstallReferrerParser.parse(raw)
        for ((k, v) in parts) {
            assertEquals("Expected $k=$v", v, claims.clickIds[k])
        }
    }

    @Test
    fun `case insensitive key matching`() {
        val claims = InstallReferrerParser.parse("GCLID=upper&Fbclid=Mixed")
        assertEquals("upper", claims.clickIds["gclid"])
        assertEquals("Mixed", claims.clickIds["fbclid"])
    }

    @Test
    fun `url decoded values`() {
        val claims = InstallReferrerParser.parse("utm_campaign=summer%20launch%20!")
        assertEquals("summer launch !", claims.utm["utm_campaign"])
    }

    @Test
    fun `plus signs become spaces`() {
        val claims = InstallReferrerParser.parse("utm_source=google+ads")
        assertEquals("google ads", claims.utm["utm_source"])
    }

    @Test
    fun `unknown keys go to other bucket`() {
        val claims = InstallReferrerParser.parse("custom_param=x&mystery=y&gclid=g1")
        assertEquals("x", claims.other["custom_param"])
        assertEquals("y", claims.other["mystery"])
        assertEquals("g1", claims.clickIds["gclid"])
        assertTrue(claims.utm.isEmpty())
    }

    @Test
    fun `hasAnyClickId true when click id present`() {
        val claims = InstallReferrerParser.parse("gclid=x")
        assertTrue(claims.hasAnyClickId())
    }

    @Test
    fun `hasAnyClickId false when only utms`() {
        val claims = InstallReferrerParser.parse("utm_source=google")
        assertFalse(claims.hasAnyClickId())
        assertTrue(claims.hasAnyAttribution())
    }

    @Test
    fun `empty values skipped`() {
        val claims = InstallReferrerParser.parse("gclid=&fbclid=good")
        assertFalse(claims.clickIds.containsKey("gclid"))
        assertEquals("good", claims.clickIds["fbclid"])
    }

    @Test
    fun `malformed pairs skipped`() {
        val claims = InstallReferrerParser.parse("=orphan&badkey&gclid=good&=")
        assertEquals(1, claims.clickIds.size)
        assertEquals("good", claims.clickIds["gclid"])
    }

    @Test
    fun `all 5 utm parameters parse into utm bucket`() {
        val raw = "utm_source=google&utm_medium=cpc&utm_campaign=launch&utm_term=apex&utm_content=hero"
        val claims = InstallReferrerParser.parse(raw)
        assertEquals(5, claims.utm.size)
        assertEquals("cpc", claims.utm["utm_medium"])
        assertEquals("hero", claims.utm["utm_content"])
    }
}
