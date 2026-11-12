/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Robust LocalStorage wrapper with QuotaExceededError protection,
 * automatic cache pruning, and graceful fallbacks.
 */
class SafeStorageManager {
  private inMemoryFallback: Map<string, string> = new Map();

  constructor() {
    this.pruneRedundantStorage();
  }

  /**
   * Proactively removes large redundant caches from localStorage that
   * already reside authoritatively in IndexedDB (e.g. product catalog with base64 images).
   */
  public pruneRedundantStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      // Products are authoritative in IndexedDB ('clothingDb'), remove from localStorage
      window.localStorage.removeItem('wbms_products');
      // If audit logs exceed 50 entries in localStorage, trim them
      const audit = window.localStorage.getItem('wbms_audit_logs');
      if (audit && audit.length > 50000) {
        try {
          const parsed = JSON.parse(audit);
          if (Array.isArray(parsed) && parsed.length > 20) {
            window.localStorage.setItem('wbms_audit_logs', JSON.stringify(parsed.slice(-20)));
          }
        } catch {
          window.localStorage.removeItem('wbms_audit_logs');
        }
      }
    } catch (e) {
      console.warn('[SafeStorage] Notice during initial storage prune:', e);
    }
  }

  public getItem(key: string): string | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch (e) {
      console.warn(`[SafeStorage] Failed to read key "${key}":`, e);
    }
    return this.inMemoryFallback.get(key) || null;
  }

  public setItem(key: string, value: string): boolean {
    // Always keep in-memory fallback updated
    this.inMemoryFallback.set(key, value);

    try {
      if (typeof window === 'undefined' || !window.localStorage) return true;
      window.localStorage.setItem(key, value);
      return true;
    } catch (err: any) {
      console.warn(`[SafeStorage] QuotaExceededError or write error for "${key}":`, err?.message || err);

      // Attempt emergency quota recovery by clearing large redundant keys
      try {
        window.localStorage.removeItem('wbms_products');
        window.localStorage.removeItem('wbms_audit_logs');
        // If the key being saved is cart, and it still fails, try once more
        window.localStorage.setItem(key, value);
        return true;
      } catch (retryErr: any) {
        console.warn(`[SafeStorage] Storage write still failed after pruning. Kept safely in-memory:`, retryErr?.message || retryErr);
        return false;
      }
    }
  }

  public removeItem(key: string): void {
    this.inMemoryFallback.delete(key);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch (e) {
      console.warn(`[SafeStorage] Failed to remove key "${key}":`, e);
    }
  }

  public clear(): void {
    this.inMemoryFallback.clear();
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.clear();
      }
    } catch (e) {
      console.warn('[SafeStorage] Failed to clear storage:', e);
    }
  }
}

export const safeStorage = new SafeStorageManager();
