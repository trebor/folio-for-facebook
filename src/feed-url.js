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
 * Returns true when the URL points to Facebook's Friends feed.
 * @param {string} urlString
 * @returns {boolean}
 */
function isFriendsFeedUrl(urlString) {
  const url = parseUrl(urlString);
  if (!url) return false;
  if (!FEED_URL_RULES.FACEBOOK_HOSTS.has(url.hostname)) return false;
  if (!FEED_URL_RULES.HOME_PATHS.has(url.pathname)) return false;

  return (
    url.searchParams.get(FEED_URL_RULES.FRIENDS_FILTER_PARAM) ===
    FEED_URL_RULES.FRIENDS_FILTER_VALUE
  );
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
 * Builds the Friends feed URL while preserving the current Facebook host.
 * @param {string} [currentUrlString]
 * @returns {string}
 */
function buildFriendsFeedUrl(currentUrlString) {
  const parsed = currentUrlString ? parseUrl(currentUrlString) : null;
  const origin =
    parsed && FEED_URL_RULES.FACEBOOK_HOSTS.has(parsed.hostname)
      ? parsed.origin
      : DEFAULT_FACEBOOK_ORIGIN;

  const params = new URLSearchParams({
    [FEED_URL_RULES.FRIENDS_FILTER_PARAM]: FEED_URL_RULES.FRIENDS_FILTER_VALUE,
    [FEED_URL_RULES.FRIENDS_SORT_PARAM]: FEED_URL_RULES.FRIENDS_SORT_VALUE,
  });

  return `${origin}/?${params.toString()}`;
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
  isFriendsFeedUrl,
  isHomeFeedUrl,
  isPostOrMediaModalUrl,
  buildFriendsFeedUrl,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FEED_URL;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { FEED_URL });
}
