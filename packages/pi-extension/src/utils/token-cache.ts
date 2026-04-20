/**
 * LRU in-memory token cache with debounced keytar persistence.
 *
 * - Max 10 entries in-memory (LRU eviction).
 * - keytar writes are debounced at 100 ms to avoid hammering the OS keychain.
 * - Service name: pi-email-bridge (from KEYTAR_SERVICE env, with a safe default).
 * - Account key format: `${provider}:${accountId}:tokens`
 * - Atomic load/flush operations: load reads from keytar on cold start;
 *   flush writes all dirty entries immediately (used on session_end).
 */

import { buildCacheKey } from "@pi-email-bridge/shared";
import type { TokenBundle } from "@pi-email-bridge/shared";

/* ── Constants ─────────────────────────────────────────────────────────────── */

const MAX_ENTRIES = 10;
const DEBOUNCE_MS = 100;
const SERVICE = process.env["KEYTAR_SERVICE"] ?? "pi-email-bridge";

/* ── Lazy keytar import ─────────────────────────────────────────────────────── */

type Keytar = typeof import("keytar");
let _keytar: Keytar | undefined;

async function getKeytar(): Promise<Keytar> {
  if (!_keytar) {
    _keytar = await import("keytar");
  }
  return _keytar;
}

/* ── LRU implementation ─────────────────────────────────────────────────────── */

interface CacheEntry {
  bundle: TokenBundle;
  dirty: boolean;
  cacheKey: string;
}

/** Doubly-linked-list node for O(1) LRU operations. */
interface LRUNode {
  cacheKey: string;
  prev: LRUNode | null;
  next: LRUNode | null;
}

class LRUTokenCache {
  private readonly map = new Map<string, CacheEntry>();
  private readonly nodeMap = new Map<string, LRUNode>();
  private head: LRUNode | null = null; // Most recently used
  private tail: LRUNode | null = null; // Least recently used
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  /* ── Public API ─────────────────────────────────────────────────────────── */

  /**
   * Returns a cached token bundle, or undefined if not present.
   */
  get(provider: string, accountId: string): TokenBundle | undefined {
    const key = buildCacheKey(provider, accountId);
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.touch(key);
    return entry.bundle;
  }

  /**
   * Stores a token bundle in the cache and schedules a keytar write.
   */
  set(provider: string, accountId: string, bundle: TokenBundle): void {
    const key = buildCacheKey(provider, accountId);
    if (this.map.has(key)) {
      // Update existing entry
      const entry = this.map.get(key)!;
      entry.bundle = bundle;
      entry.dirty = true;
      this.touch(key);
    } else {
      // Evict LRU if at capacity
      if (this.map.size >= MAX_ENTRIES) {
        this.evictLRU();
      }
      // Insert new entry
      const entry: CacheEntry = { bundle, dirty: true, cacheKey: key };
      this.map.set(key, entry);
      this.pushFront(key);
    }
    this.schedulePersist();
  }

  /**
   * Removes a token bundle from both the in-memory cache and keytar.
   */
  async delete(provider: string, accountId: string): Promise<void> {
    const key = buildCacheKey(provider, accountId);
    this.map.delete(key);
    this.removeNode(key);
    const kt = await getKeytar();
    await kt.deletePassword(SERVICE, key);
  }

  /**
   * Loads a single entry from keytar into the in-memory cache (cold start).
   * No-op if entry is already cached.
   */
  async load(provider: string, accountId: string): Promise<TokenBundle | undefined> {
    const key = buildCacheKey(provider, accountId);
    if (this.map.has(key)) return this.map.get(key)!.bundle;

    const kt = await getKeytar();
    const raw = await kt.getPassword(SERVICE, key);
    if (!raw) return undefined;

    let bundle: TokenBundle;
    try {
      bundle = JSON.parse(raw) as TokenBundle;
    } catch {
      // Corrupt keytar entry — delete it
      await kt.deletePassword(SERVICE, key);
      return undefined;
    }

    // Add to cache without marking dirty (already persisted)
    if (this.map.size >= MAX_ENTRIES) this.evictLRU();
    this.map.set(key, { bundle, dirty: false, cacheKey: key });
    this.pushFront(key);
    return bundle;
  }

  /**
   * Immediately persists all dirty entries to keytar.
   * Called during session_end to ensure no writes are pending.
   */
  async flush(): Promise<void> {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    await this.persistDirty();
  }

  /* ── Private helpers ────────────────────────────────────────────────────── */

  private schedulePersist(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.persistDirty();
    }, DEBOUNCE_MS);
  }

  private async persistDirty(): Promise<void> {
    const kt = await getKeytar();
    const writes: Promise<void>[] = [];
    for (const [, entry] of this.map) {
      if (entry.dirty) {
        entry.dirty = false;
        writes.push(
          kt.setPassword(SERVICE, entry.cacheKey, JSON.stringify(entry.bundle))
        );
      }
    }
    await Promise.all(writes);
  }

  private touch(key: string): void {
    const node = this.nodeMap.get(key);
    if (!node || node === this.head) return;
    this.removeNode(key);
    this.pushFront(key);
  }

  private pushFront(key: string): void {
    const node: LRUNode = { cacheKey: key, prev: null, next: this.head };
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
    this.nodeMap.set(key, node);
  }

  private removeNode(key: string): void {
    const node = this.nodeMap.get(key);
    if (!node) return;
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = null;
    node.next = null;
    this.nodeMap.delete(key);
  }

  private evictLRU(): void {
    if (!this.tail) return;
    const lruKey = this.tail.cacheKey;
    // If the entry is dirty, attempt a best-effort async persist
    const entry = this.map.get(lruKey);
    if (entry?.dirty) {
      void getKeytar().then((kt) =>
        kt.setPassword(SERVICE, lruKey, JSON.stringify(entry.bundle))
      );
    }
    this.map.delete(lruKey);
    this.removeNode(lruKey);
  }
}

/** Singleton token cache shared across all tools. */
export const tokenCache = new LRUTokenCache();
