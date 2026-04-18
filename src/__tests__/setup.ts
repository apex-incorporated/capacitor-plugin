/**
 * Test setup — wires fake-indexeddb into the global scope so `IndexedDBStorage`
 * works in Vitest's Node environment without a real browser.
 */
import "fake-indexeddb/auto";
