'use strict';

const FEED_URL_RULES =
  typeof module !== 'undefined' && module.exports
    ? require('./rules')
    : globalThis.FBFO.RULES;

const DEFAULT_FACEBOOK_ORIGIN = 'https://www.facebook.com';

/**
 * Parses a URL string safely, returning null on invalid input.
 * @param {string} urlString
 * @returns {URL | null}
 */
function parseUrl(urlString) {
  try {
    return new URL(urlString);
  } catch {
    return null;
  }
}

/**
 * Normalizes a requested feed filter to one of Facebook's supported Feeds tabs.
 * @param {string | null | undefined} filter
 * @returns {string}
 */
function normalizeFeedFilter(filter) {
  const value = String(filter || '').toLowerCase();
  return FEED_URL_RULES.FEED_FILTERS.includes(value)
    ? value
    : FEED_URL_RULES.DEFAULT_FEED_FILTER;
}

/**
 * Extracts the active Feeds filter (`all`, `favorites`, `friends`, `groups`,
 * `pages`) from a Facebook URL, or null if not a chronological Feeds URL.
 * @param {string} urlString
 * @returns {string | null}
 */
function getFeedFilterFromUrl(urlString) {
  const url = parseUrl(urlString);
  if (!url) return null;
  if (!FEED_URL_RULES.FACEBOOK_HOSTS.has(url.hostname)) return null;
  if (!FEED_URL_RULES.HOME_PATHS.has(url.pathname)) return null;

  const filter = String(
    url.searchParams.get(FEED_URL_RULES.FRIENDS_FILTER_PARAM) || '',
  ).toLowerCase();
  return FEED_URL_RULES.FEED_FILTERS.includes(filter) ? filter : null;
}

/**
 * Returns true when the URL points to any supported Facebook Feeds tab.
 * @param {string} urlString
 * @returns {boolean}
 */
function isFolioFeedUrl(urlString) {
  return getFeedFilterFromUrl(urlString) !== null;
}

/**
 * Returns true when the URL points specifically to Facebook's Friends feed.
 * @param {string} urlString
 * @returns {boolean}
 */
function isFriendsFeedUrl(urlString) {
  return getFeedFilterFromUrl(urlString) === FEED_URL_RULES.FRIENDS_FILTER_VALUE;
}

/**
 * Returns true when the URL is Facebook's main Home feed (not an explicit
 * filter view or permalink).
 * @param {string} urlString
 * @returns {boolean}
 */
function isHomeFeedUrl(urlString) {
  const url = parseUrl(urlString);
  if (!url) return false;
  if (!FEED_URL_RULES.FACEBOOK_HOSTS.has(url.hostname)) return false;
  if (!FEED_URL_RULES.HOME_PATHS.has(url.pathname)) return false;
  if (url.searchParams.has(FEED_URL_RULES.FRIENDS_FILTER_PARAM)) return false;

  const hasNonHomeParam = FEED_URL_RULES.NON_HOME_QUERY_PARAMS.some((param) =>
    url.searchParams.has(param),
  );
  return !hasNonHomeParam;
}

/**
 * Builds a chronological Facebook Feeds URL for the chosen filter while
 * preserving the current Facebook host.
 * @param {string} [currentUrlString]
 * @param {string} [filter]
 * @returns {string}
 */
function buildFeedUrl(currentUrlString, filter) {
  const parsed = currentUrlString ? parseUrl(currentUrlString) : null;
  const origin =
    parsed && FEED_URL_RULES.FACEBOOK_HOSTS.has(parsed.hostname)
      ? parsed.origin
      : DEFAULT_FACEBOOK_ORIGIN;

  const params = new URLSearchParams({
    [FEED_URL_RULES.FRIENDS_FILTER_PARAM]: normalizeFeedFilter(filter),
    [FEED_URL_RULES.FRIENDS_SORT_PARAM]: FEED_URL_RULES.FRIENDS_SORT_VALUE,
  });

  return `${origin}/?${params.toString()}`;
}

/**
 * Builds the Friends feed URL while preserving the current Facebook host.
 * @param {string} [currentUrlString]
 * @returns {string}
 */
function buildFriendsFeedUrl(currentUrlString) {
  return buildFeedUrl(currentUrlString, FEED_URL_RULES.FRIENDS_FILTER_VALUE);
}

const MODAL_PATH_RE =
  /^\/(?:[^/]+\/(?:posts|videos)\/|groups\/[^/]+\/(?:posts|permalink)\/|permalink\.php|story\.php|photo(?:\.php)?|watch|reel\/|events\/)/i;

/**
 * Returns true when a Facebook URL is a post, photo, video, reel, or event
 * detail URL that Facebook commonly opens as a modal dialog over the feed
 * (as opposed to navigating to a profile, Settings, Groups list, etc.).
 * @param {string} urlString
 * @returns {boolean}
 */
function isPostOrMediaModalUrl(urlString) {
  const url = parseUrl(urlString);
  if (!url) return false;
  if (!FEED_URL_RULES.FACEBOOK_HOSTS.has(url.hostname)) return false;

  if (MODAL_PATH_RE.test(url.pathname)) return true;

  if (FEED_URL_RULES.HOME_PATHS.has(url.pathname)) {
    return FEED_URL_RULES.NON_HOME_QUERY_PARAMS.some((param) =>
      url.searchParams.has(param),
    );
  }
  return false;
}

const FEED_URL = {
  normalizeFeedFilter,
  getFeedFilterFromUrl,
  isFolioFeedUrl,
  isFriendsFeedUrl,
  isHomeFeedUrl,
  isPostOrMediaModalUrl,
  buildFeedUrl,
  buildFriendsFeedUrl,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FEED_URL;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { FEED_URL });
}
