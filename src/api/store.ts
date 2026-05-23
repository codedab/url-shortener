// ── Store ─────────────────────────────────────────────────────────────────────
// Single source of truth. Owns the ShortLink array, exposes typed CRUD + analytics,
// and handles all localStorage reads/writes.

import type {
  ShortLink,
  ClickEvent,
  CreateLinkRequest,
  ApiResponse,
  Analytics,
} from '../types/index.js';

import { isShortLink, isSortKey } from '../types/index.js';

import {
  isValidUrl,
  isValidShortCode,
  generateId,
  generateShortCode,
} from '../utils/validators.js';

const STORAGE_KEY  = 'urlshortener_links_v1' as const;
const SORT_KEY     = 'urlshortener_sort_v1'  as const;
const BASE_URL     = 'https://lnk.io/'       as const;

// ── Private helpers ───────────────────────────────────────────────────────────

function loadLinks(): ShortLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isShortLink);
  } catch {
    return [];
  }
}

function saveLinks(links: ShortLink[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

// ── Public API ────────────────────────────────────────────────────────────────

export const Store = {
  // ── Queries ─────────────────────────────────────────────────────────────────

  getAll(): ShortLink[] {
    return loadLinks();
  },

  getByShortCode(shortCode: string): ShortLink | undefined {
    return loadLinks().find(l => l.shortCode === shortCode);
  },

  getStoredSortKey(): string {
    return localStorage.getItem(SORT_KEY) ?? 'newest';
  },

  saveSortKey(sort: string): void {
    if (isSortKey(sort)) localStorage.setItem(SORT_KEY, sort);
  },

  // ── Mutations ────────────────────────────────────────────────────────────────

  create(req: CreateLinkRequest): ApiResponse<ShortLink> {
    if (!isValidUrl(req.url)) {
      return { success: false, error: 'Invalid URL — must start with http:// or https://' };
    }

    const links = loadLinks();

    let shortCode: string;

    if (req.customCode !== undefined && req.customCode !== '') {
      if (!isValidShortCode(req.customCode)) {
        return {
          success: false,
          error: 'Custom code must be 3–20 characters: letters, digits, dashes, underscores.',
        };
      }
      if (links.some(l => l.shortCode === req.customCode)) {
        return { success: false, error: `"${req.customCode}" is already taken.` };
      }
      shortCode = req.customCode;
    } else {
      // Generate a unique code — retry up to 10 times
      let attempts = 0;
      do {
        shortCode = generateShortCode();
        attempts++;
      } while (links.some(l => l.shortCode === shortCode) && attempts < 10);
    }

    const newLink: ShortLink = {
      id:          generateId(),
      originalUrl: req.url,
      shortCode,
      shortUrl:    BASE_URL + shortCode,
      clicks:      0,
      createdAt:   new Date().toISOString(),
      clickHistory: [],
    };

    saveLinks([...links, newLink]);
    return { success: true, data: newLink };
  },

  recordClick(shortCode: string): boolean {
    const links = loadLinks();
    const idx   = links.findIndex(l => l.shortCode === shortCode);
    if (idx === -1) return false;

    const event: ClickEvent = {
      timestamp: new Date().toISOString(),
      referrer:  document.referrer || 'direct',
      userAgent: navigator.userAgent.slice(0, 80),
    };

    links[idx] = {
      ...links[idx],
      clicks:       links[idx].clicks + 1,
      clickHistory: [...links[idx].clickHistory, event],
    };

    saveLinks(links);
    return true;
  },

  delete(id: string): boolean {
    const links    = loadLinks();
    const filtered = links.filter(l => l.id !== id);
    if (filtered.length === links.length) return false;
    saveLinks(filtered);
    return true;
  },

  // ── Analytics ────────────────────────────────────────────────────────────────

  getAnalytics(): Analytics {
    const links      = loadLinks();
    const todayStart = new Date().setHours(0, 0, 0, 0);

    const totalClicks = links.reduce<number>((sum, l) => sum + l.clicks, 0);

    const activeToday = links.filter(l =>
      l.clickHistory.some(c => new Date(c.timestamp).getTime() >= todayStart)
    ).length;

    const avgClicksPerLink = links.length > 0 ? Math.round(totalClicks / links.length) : 0;

    const topLinks = [...links]
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 5);

    return { totalLinks: links.length, totalClicks, activeToday, avgClicksPerLink, topLinks };
  },

  // ── Seed ─────────────────────────────────────────────────────────────────────

  seedIfEmpty(): void {
    if (loadLinks().length > 0) return;

    const demos: CreateLinkRequest[] = [
      { url: 'https://www.typescriptlang.org/docs/handbook/2/types-from-types.html', customCode: 'ts-docs' },
      { url: 'https://github.com/typescript-eslint/typescript-eslint',              customCode: 'ts-lint' },
      { url: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API',      customCode: 'idb-mdn' },
      { url: 'https://vitejs.dev/guide/',                                           customCode: 'vite-guide' },
    ];

    demos.forEach(d => {
      const result = Store.create(d);
      if (result.success && d.customCode) {
        const count = Math.floor(Math.random() * 50) + 8;
        for (let i = 0; i < count; i++) Store.recordClick(d.customCode);
      }
    });
  },
} as const;
