package inc.apex.capacitor

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeepLinkManagerTest {

    @Test
    fun `consumeInitialUrl returns null when never set`() {
        val mgr = DeepLinkManager()
        assertNull(mgr.consumeInitialUrl())
    }

    @Test
    fun `consumeInitialUrl returns stored url`() {
        val mgr = DeepLinkManager()
        mgr.setInitialUrl("https://links.apex.inc/abc")
        assertEquals("https://links.apex.inc/abc", mgr.consumeInitialUrl())
    }

    @Test
    fun `consumeInitialUrl is one shot`() {
        val mgr = DeepLinkManager()
        mgr.setInitialUrl("apexapp://home")
        mgr.consumeInitialUrl()
        assertNull(mgr.consumeInitialUrl())
    }

    @Test
    fun `setInitialUrl does not overwrite`() {
        val mgr = DeepLinkManager()
        mgr.setInitialUrl("apexapp://first")
        mgr.setInitialUrl("apexapp://second")
        assertEquals("apexapp://first", mgr.consumeInitialUrl())
    }

    @Test
    fun `warm link dispatches to handler`() {
        val mgr = DeepLinkManager()
        var received: String? = null
        mgr.setWarmLinkHandler { received = it }
        mgr.deliverWarmLink("apexapp://warm")
        assertEquals("apexapp://warm", received)
    }

    @Test
    fun `warm link replaces handler`() {
        val mgr = DeepLinkManager()
        var first = 0
        var second = 0
        mgr.setWarmLinkHandler { first++ }
        mgr.setWarmLinkHandler { second++ }
        mgr.deliverWarmLink("apexapp://x")
        assertEquals(0, first)
        assertEquals(1, second)
    }

    @Test
    fun `isValidDeepLink accepts https`() {
        assertTrue(DeepLinkManager.isValidDeepLink("https://links.apex.inc/abc"))
    }

    @Test
    fun `isValidDeepLink accepts custom scheme`() {
        assertTrue(DeepLinkManager.isValidDeepLink("apexapp://home"))
    }

    @Test
    fun `isValidDeepLink rejects empty`() {
        assertFalse(DeepLinkManager.isValidDeepLink(""))
    }

    @Test
    fun `isValidDeepLink rejects file url`() {
        assertFalse(DeepLinkManager.isValidDeepLink("file:///tmp/x"))
    }

    @Test
    fun `isValidDeepLink rejects url without scheme`() {
        assertFalse(DeepLinkManager.isValidDeepLink("apex.inc/path"))
    }
}
