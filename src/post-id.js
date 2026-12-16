'use strict';

const POST_ID_RULES =
  typeof module !== 'undefined' && module.exports
    ? require('./rules')
    : globalThis.FBFO.RULES;

const DEFAULT_ORIGIN = 'https://www.facebook.com';
const MAX_FINGERPRINT_TEXT = 240;
const RELATIVE_TIME_RE =
  /^(just now|\d+\s*(s|m|h|d|w|y|min|mins|hr|hrs|sec|secs|day|days|wk|wks))$/i;

/**
 * Computes a deterministic 32-bit FNV-1a hex hash for fallback post fingerprints.
 * @param {string} input
 * @returns {string}
 */
function fnv1aHex(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Returns true when a feed post container is currently a Facebook virtualized
 * placeholder (`data-virtualized="true"`).
 * @param {Element | null | undefined} postEl
 * @returns {boolean}
 */
function hasVirtualizedPlaceholder(postEl) {
  if (!postEl || typeof postEl.querySelector !== 'function') return false;
  return Boolean(postEl.querySelector(POST_ID_RULES.VIRTUALIZED_SELECTOR));
}

/**
 * Returns true when a feed post container has no virtualized placeholder AND
 * contains no visible text or media (an empty/tombstoned Facebook story shell).
 * @param {Element | null | undefined} postEl
 * @returns {boolean}
 */
function isEmptyPostShell(postEl) {
  if (!postEl) return true;
  if (hasVirtualizedPlaceholder(postEl)) return false;

  const text = String(postEl.textContent || '').trim();
  if (text.length > 0) return false;

  if (typeof postEl.querySelector === 'function') {
    const hasMedia = Boolean(
      postEl.querySelector('img, video, iframe, canvas, a[href]'),
    );
    if (hasMedia) return false;
  }
  return true;
}

/**
 * Returns true when a feed post container is currently a Facebook virtualized
 * placeholder or empty skeleton rather than a hydrated story.
 * @param {Element | null | undefined} postEl
 * @returns {boolean}
 */
function isVirtualizedPost(postEl) {
  if (!postEl) return true;
  if (hasVirtualizedPlaceholder(postEl)) return true;
  return isEmptyPostShell(postEl);
}

/**
 * Extracts a canonical, tracking-free post identifier from a Facebook link href,
 * or returns null if the link is not a post/content permalink.
 * @param {string} href
 * @returns {string | null}
 */
function canonicalizePermalink(href) {
  if (!href || href === '#') return null;

  let url;
  try {
    url = new URL(href, DEFAULT_ORIGIN);
  } catch {
    return null;
  }

  if (!POST_ID_RULES.FACEBOOK_HOSTS.has(url.hostname)) return null;

  const path = url.pathname.replace(/\/+$/, '');

  const groupPostMatch = path.match(/^\/groups\/([^/]+)\/(?:posts|permalink)\/([^/]+)$/);
  if (groupPostMatch) {
    return `group:${groupPostMatch[1]}/${groupPostMatch[2]}`;
  }

  const userPostMatch = path.match(/^\/([^/]+)\/posts\/([^/]+)$/);
  if (userPostMatch) {
    return `post:${userPostMatch[1]}/${userPostMatch[2]}`;
  }

  if (path === '/permalink.php' || path === '/story.php') {
    const storyFbid = url.searchParams.get('story_fbid');
    const id = url.searchParams.get('id') || '';
    if (storyFbid) {
      return `story:${id}:${storyFbid}`;
    }
  }

  if (path === '/photo' || path === '/photo.php') {
    const fbid = url.searchParams.get('fbid');
    if (fbid) return `photo:${fbid}`;
  }

  const videoMatch = path.match(/^\/[^/]+\/videos\/([^/]+)$/);
  if (videoMatch) {
    return `video:${videoMatch[1]}`;
  }

  if (path === '/watch') {
    const videoId = url.searchParams.get('v');
    if (videoId) return `video:${videoId}`;
  }

  const reelMatch = path.match(/^\/reel\/([^/]+)$/);
  if (reelMatch) {
    return `reel:${reelMatch[1]}`;
  }

  const eventMatch = path.match(/^\/events\/([^/]+)$/);
  if (eventMatch) {
    return `event:${eventMatch[1]}`;
  }

  return null;
}

/**
 * Extracts a normalized author key from the first profile link inside a post.
 * @param {Element} postEl
 * @returns {string}
 */
function extractAuthorKey(postEl) {
  const links = postEl.querySelectorAll('a[href]');
  for (let i = 0; i < links.length; i += 1) {
    const href = String(links[i].getAttribute('href') || '');
    if (!href || href === '#') continue;

    let url;
    try {
      url = new URL(href, DEFAULT_ORIGIN);
    } catch {
      continue;
    }

    if (!POST_ID_RULES.FACEBOOK_HOSTS.has(url.hostname)) continue;
    const path = url.pathname.replace(/\/+$/, '');
    if (!path || path === '/' || path === '/home.php') continue;

    if (path === '/profile.php') {
      const id = url.searchParams.get('id');
      if (id) return `profile:${id}`;
      continue;
    }

    const firstSegment = path.split('/').filter(Boolean)[0];
    if (
      firstSegment &&
      !['stories', 'events', 'watch', 'reel', 'photo', 'photo.php', 'l.php'].includes(
        firstSegment,
      )
    ) {
      return firstSegment.toLowerCase();
    }
  }
  return 'unknown';
}

/**
 * Extracts a stable identifier for a hydrated Facebook feed post.
 * Prefers canonical permalink URLs and falls back to an author+content hash.
 * @param {Element} postEl
 * @returns {string | null}
 */
function extractPostId(postEl) {
  if (isVirtualizedPost(postEl)) return null;

  const links = postEl.querySelectorAll('a[href]');
  for (let i = 0; i < links.length; i += 1) {
    const href = String(links[i].getAttribute('href') || '');
    const canonical = canonicalizePermalink(href);
    if (canonical) return canonical;
  }

  const author = extractAuthorKey(postEl);
  const textParts = [];
  const spans = postEl.querySelectorAll('span[dir="auto"]');
  for (let i = 0; i < spans.length; i += 1) {
    const chunk = String(spans[i].textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!chunk || chunk.length < 3) continue;
    if (RELATIVE_TIME_RE.test(chunk)) continue;
    if (/^\d+$/.test(chunk)) continue;
    textParts.push(chunk);
    if (textParts.join(' ').length >= MAX_FINGERPRINT_TEXT) break;
  }

  const combined = textParts.join(' ').slice(0, MAX_FINGERPRINT_TEXT).toLowerCase();
  if (!combined && author === 'unknown') return null;

  return `fp:${author}:${fnv1aHex(combined)}`;
}

/**
 * Returns true if postId is present in the seenMap.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string | null | undefined} postId
 * @returns {boolean}
 */
function isSeenInMap(seenMap, postId) {
  if (!postId || !seenMap || typeof seenMap !== 'object') return false;
  return Object.prototype.hasOwnProperty.call(seenMap, postId);
}

/**
 * Returns a new seenMap with postId recorded at `now`, pruned to `maxEntries`
 * most recent items so local storage stays bounded.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string} postId
 * @param {number} [now]
 * @param {number} [maxEntries]
 * @returns {Record<string, number>}
 */
function markSeenInMap(
  seenMap,
  postId,
  now = Date.now(),
  maxEntries = POST_ID_RULES.MAX_SEEN_POSTS,
) {
  const next = { ...(seenMap || {}) };
  if (!postId) return next;

  next[postId] = now;
  const keys = Object.keys(next);
  if (keys.length <= maxEntries) return next;

  keys.sort((a, b) => next[b] - next[a]);
  const pruned = {};
  for (let i = 0; i < maxEntries; i += 1) {
    const key = keys[i];
    pruned[key] = next[key];
  }
  return pruned;
}

/**
 * Returns a new seenMap with postId removed.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string | null | undefined} postId
 * @returns {Record<string, number>}
 */
function unmarkSeenInMap(seenMap, postId) {
  const next = { ...(seenMap || {}) };
  if (postId && Object.prototype.hasOwnProperty.call(next, postId)) {
    delete next[postId];
  }
  return next;
}

const POST_ID = {
  hasVirtualizedPlaceholder,
  isEmptyPostShell,
  isVirtualizedPost,
  canonicalizePermalink,
  extractPostId,
  isSeenInMap,
  markSeenInMap,
  unmarkSeenInMap,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = POST_ID;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { POST_ID });
}
