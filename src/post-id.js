'use strict';

const POST_ID_RULES =
  typeof module !== 'undefined' && module.exports
    ? require('./rules')
    : globalThis.FBFO.RULES;

const DEFAULT_ORIGIN = 'https://www.facebook.com';
const MAX_FINGERPRINT_TEXT = 80;
const MIN_TEXT_ONLY_FINGERPRINT = 20;
const EPHEMERAL_PFBID_RE = /^pfbid/i;
const FBCDN_PHOTO_ID_RE = /\/(\d{6,}_\d{6,}(?:_\d{6,})?_[a-z])\./i;
const AVATAR_SIZE_PARAM_RE = /[?&](?:ctp|stp)=[^&]*[sp](?:32|36|40|48|50|60|80)x(?:32|36|40|48|50|60|80)/i;
const TRAILING_UI_RE = /(?:\s*(?:\.\.\.|…)?\s*(?:see more|see less|see translation))+$/gi;
const OBFUSCATED_TOKEN_RE = /^[A-Za-z0-9_-]{24,}$/;
const VOLATILE_TEXT_RE =
  /^(just now|yesterday.*|\d+\s*(s|m|h|d|w|y|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours|day|days|wk|wks|week|weeks)(\s+ago)?|\d+\s+(comment|comments|share|shares|like|likes|view|views)|see more|see less|see translation|like|comment|share|send)$/i;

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
 * Extracts a stable, tracking-free post identifier from a Facebook link href,
 * or returns null if the link is not a stable post/content permalink.
 * Ignores session-salted `pfbid...` tokens because Facebook rotates them across
 * sessions for the same post.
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
  if (groupPostMatch && !EPHEMERAL_PFBID_RE.test(groupPostMatch[2])) {
    return `group:${groupPostMatch[1]}/${groupPostMatch[2]}`;
  }

  const userPostMatch = path.match(/^\/([^/]+)\/posts\/([^/]+)$/);
  if (userPostMatch && !EPHEMERAL_PFBID_RE.test(userPostMatch[2])) {
    return `post:${userPostMatch[1]}/${userPostMatch[2]}`;
  }

  if (path === '/permalink.php' || path === '/story.php') {
    const storyFbid = url.searchParams.get('story_fbid');
    const id = url.searchParams.get('id') || '';
    if (storyFbid && !EPHEMERAL_PFBID_RE.test(storyFbid)) {
      return `story:${id}:${storyFbid}`;
    }
  }

  if (path === '/photo' || path === '/photo.php') {
    const fbid = url.searchParams.get('fbid');
    if (fbid && !EPHEMERAL_PFBID_RE.test(fbid)) return `photo:${fbid}`;
  }

  const videoMatch = path.match(/^\/[^/]+\/videos\/([^/]+)$/);
  if (videoMatch && !EPHEMERAL_PFBID_RE.test(videoMatch[1])) {
    return `video:${videoMatch[1]}`;
  }

  if (path === '/watch') {
    const videoId = url.searchParams.get('v');
    if (videoId && !EPHEMERAL_PFBID_RE.test(videoId)) return `video:${videoId}`;
  }

  const reelMatch = path.match(/^\/reel\/([^/]+)$/);
  if (reelMatch && !EPHEMERAL_PFBID_RE.test(reelMatch[1])) {
    return `reel:${reelMatch[1]}`;
  }

  const eventMatch = path.match(/^\/events\/([^/]+)$/);
  if (eventMatch && !EPHEMERAL_PFBID_RE.test(eventMatch[1])) {
    return `event:${eventMatch[1]}`;
  }

  return null;
}

function extractAuthorFromLinks(links) {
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

    const storyUserMatch = path.match(/^\/stories\/(\d+)(?:\/|$)/);
    if (storyUserMatch) {
      return `profile:${storyUserMatch[1]}`;
    }

    const groupUserMatch = path.match(/^\/groups\/[^/]+\/user\/(\d+)(?:\/|$)/);
    if (groupUserMatch) {
      return `profile:${groupUserMatch[1]}`;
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
  return null;
}

/**
 * Extracts a normalized author key, preferring links inside Facebook's
 * `profile_name` header before falling back to all links in the post.
 * @param {Element} postEl
 * @returns {string}
 */
function extractAuthorKey(postEl) {
  const profileHeader = postEl.querySelector('[data-ad-rendering-role="profile_name"]');
  if (profileHeader && typeof profileHeader.querySelectorAll === 'function') {
    const fromHeader = extractAuthorFromLinks(profileHeader.querySelectorAll('a[href]'));
    if (fromHeader) return fromHeader;
  }
  return extractAuthorFromLinks(postEl.querySelectorAll('a[href]')) || 'unknown';
}

/**
 * Extracts stable numeric fbcdn media filenames from post images and video
 * posters (ignoring small profile avatars and ephemeral CDN query params).
 * @param {Element} postEl
 * @returns {string[]}
 */
function extractStableMediaIds(postEl) {
  const mediaNodes = postEl.querySelectorAll('img[src], video[poster]');
  const ids = [];
  for (let i = 0; i < mediaNodes.length; i += 1) {
    const node = mediaNodes[i];
    const url = String(
      node.tagName === 'VIDEO'
        ? node.getAttribute('poster') || ''
        : node.getAttribute('src') || '',
    );
    if (!url || AVATAR_SIZE_PARAM_RE.test(url)) continue;
    const match = url.match(FBCDN_PHOTO_ID_RE);
    if (match && !ids.includes(match[1])) {
      ids.push(match[1]);
      if (ids.length >= 2) break;
    }
  }
  return ids;
}

function cleanTextChunk(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(TRAILING_UI_RE, '')
    .trim();
}

function collectTextFromNodes(nodes, minLen = 1) {
  const textParts = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const chunk = cleanTextChunk(nodes[i].textContent);
    if (!chunk || chunk.length < minLen) continue;
    if (VOLATILE_TEXT_RE.test(chunk)) continue;
    if (OBFUSCATED_TOKEN_RE.test(chunk)) continue;
    if (/^\d+$/.test(chunk)) continue;
    textParts.push(chunk);
    if (textParts.join(' ').length >= MAX_FINGERPRINT_TEXT) break;
  }
  return textParts.join(' ').slice(0, MAX_FINGERPRINT_TEXT).toLowerCase();
}

/**
 * Extracts stable post body text. Prefers `story_message` alone so volatile
 * `description` social proof and anti-scraping decoy tokens are excluded.
 * Truncates to the first 80 chars so "See more" expansion never changes the ID.
 * @param {Element} postEl
 * @returns {string}
 */
function extractStableBodyText(postEl) {
  const storyNodes = postEl.querySelectorAll('[data-ad-rendering-role="story_message"]');
  if (storyNodes.length > 0) {
    const storyText = collectTextFromNodes(storyNodes);
    if (storyText) return storyText;
  }

  const titleNodes = postEl.querySelectorAll('[data-ad-rendering-role="title"]');
  if (titleNodes.length > 0) {
    const titleText = collectTextFromNodes(titleNodes);
    if (titleText) return titleText;
  }

  return collectTextFromNodes(postEl.querySelectorAll('span[dir="auto"]'), 3);
}

/**
 * Extracts ALL stable candidate identifiers for a hydrated Facebook feed post:
 * permanent non-pfbid permalink (if present), author+text fingerprint (if any),
 * and author+media fingerprint (if any). Recording and checking all candidates
 * ensures a post still matches across reloads even when Facebook lazily adds
 * or omits a permalink href or image src.
 * @param {Element} postEl
 * @returns {string[]}
 */
function extractPostIds(postEl) {
  if (isVirtualizedPost(postEl)) return [];

  const ids = [];
  const addId = (id) => {
    if (id && !ids.includes(id)) ids.push(id);
  };

  const links = postEl.querySelectorAll('a[href]');
  for (let i = 0; i < links.length; i += 1) {
    const href = String(links[i].getAttribute('href') || '');
    const canonical = canonicalizePermalink(href);
    if (canonical) {
      addId(canonical);
      break;
    }
  }

  const author = extractAuthorKey(postEl);
  const stableText = extractStableBodyText(postEl);
  const mediaIds = extractStableMediaIds(postEl);

  if (stableText.length >= MIN_TEXT_ONLY_FINGERPRINT) {
    addId(`fp:${author}:${fnv1aHex(stableText)}`);
  } else if (stableText || mediaIds.length > 0) {
    addId(`fp:${author}:${fnv1aHex(`${stableText}|${mediaIds.join(',')}`)}`);
  }

  if (mediaIds.length > 0) {
    addId(`media:${author}:${fnv1aHex(mediaIds.join(','))}`);
  }

  return ids;
}

/**
 * Extracts the primary stable identifier for a hydrated Facebook feed post.
 * @param {Element} postEl
 * @returns {string | null}
 */
function extractPostId(postEl) {
  return extractPostIds(postEl)[0] || null;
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
 * Returns true if any candidate ID in postIds is present in seenMap.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string[] | null | undefined} postIds
 * @returns {boolean}
 */
function isAnySeenInMap(seenMap, postIds) {
  if (!Array.isArray(postIds) || postIds.length === 0) return false;
  for (let i = 0; i < postIds.length; i += 1) {
    if (isSeenInMap(seenMap, postIds[i])) return true;
  }
  return false;
}

/**
 * Returns a new seenMap with all candidate postIds recorded at `now`, pruned to
 * `maxEntries` most recent items so local storage stays bounded.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string | string[]} postIds
 * @param {number} [now]
 * @param {number} [maxEntries]
 * @returns {Record<string, number>}
 */
function markManySeenInMap(
  seenMap,
  postIds,
  now = Date.now(),
  maxEntries = POST_ID_RULES.MAX_SEEN_POSTS,
) {
  const list = Array.isArray(postIds) ? postIds : postIds ? [postIds] : [];
  const next = { ...(seenMap || {}) };
  if (list.length === 0) return next;

  for (let i = 0; i < list.length; i += 1) {
    if (list[i]) next[list[i]] = now;
  }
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
 * Returns a new seenMap with postId recorded at `now`, pruned to `maxEntries`.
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
  return markManySeenInMap(seenMap, postId, now, maxEntries);
}

/**
 * Returns a new seenMap with all candidate postIds removed.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string | string[] | null | undefined} postIds
 * @returns {Record<string, number>}
 */
function unmarkManySeenInMap(seenMap, postIds) {
  const list = Array.isArray(postIds) ? postIds : postIds ? [postIds] : [];
  const next = { ...(seenMap || {}) };
  for (let i = 0; i < list.length; i += 1) {
    const id = list[i];
    if (id && Object.prototype.hasOwnProperty.call(next, id)) {
      delete next[id];
    }
  }
  return next;
}

/**
 * Returns a new seenMap with postId removed.
 * @param {Record<string, number> | null | undefined} seenMap
 * @param {string | null | undefined} postId
 * @returns {Record<string, number>}
 */
function unmarkSeenInMap(seenMap, postId) {
  return unmarkManySeenInMap(seenMap, postId);
}

/**
 * Extracts a direct Facebook URL for opening a post in a new tab (including
 * `pfbid` permalinks, which are valid to open even though they rotate across
 * sessions). Returns null when the post has no permalink link in the DOM.
 * @param {Element | null | undefined} postEl
 * @returns {string | null}
 */
function extractOpenablePostUrl(postEl) {
  if (!postEl || typeof postEl.querySelectorAll !== 'function') return null;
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
    const isPostPath =
      /^\/groups\/[^/]+\/(?:posts|permalink)\/[^/]+$/.test(path) ||
      /^\/[^/]+\/posts\/[^/]+$/.test(path) ||
      ((path === '/permalink.php' || path === '/story.php') &&
        Boolean(url.searchParams.get('story_fbid'))) ||
      ((path === '/photo' || path === '/photo.php') &&
        Boolean(url.searchParams.get('fbid'))) ||
      /^\/[^/]+\/videos\/[^/]+$/.test(path) ||
      (path === '/watch' && Boolean(url.searchParams.get('v'))) ||
      /^\/reel\/[^/]+$/.test(path) ||
      /^\/events\/[^/]+$/.test(path);

    if (isPostPath) return url.href;
  }
  return null;
}

const POST_ID = {
  hasVirtualizedPlaceholder,
  isEmptyPostShell,
  isVirtualizedPost,
  canonicalizePermalink,
  extractOpenablePostUrl,
  extractPostIds,
  extractPostId,
  isSeenInMap,
  isAnySeenInMap,
  markSeenInMap,
  markManySeenInMap,
  unmarkSeenInMap,
  unmarkManySeenInMap,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = POST_ID;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { POST_ID });
}
