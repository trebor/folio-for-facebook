'use strict';

/**
 * Single source of truth for Facebook URL parameters, storage keys,
 * and feed DOM selectors. Update this file when Facebook changes its markup.
 */

const FACEBOOK_HOSTS = new Set(['www.facebook.com', 'web.facebook.com']);

const FRIENDS_FILTER_PARAM = 'filter';
const FRIENDS_FILTER_VALUE = 'friends';
const FEED_FILTERS = ['all', 'favorites', 'friends', 'groups', 'pages'];
const DEFAULT_FEED_FILTER = 'all';
const FRIENDS_SORT_PARAM = 'sk';
const FRIENDS_SORT_VALUE = 'h_chr';

const HOME_PATHS = new Set(['/', '/home.php']);

/** Query params on "/" that indicate a permalink or media view, not the feed. */
const NON_HOME_QUERY_PARAMS = ['fbid', 'story_fbid', 'v', 'id', 'set', 'p'];

const STORAGE_KEYS = {
  ENABLED: 'enabled',
  REDIRECT_TO_FRIENDS: 'redirectToFriends',
  SINGLE_POST_MODE: 'singlePostMode',
  HIDE_SEEN_POSTS: 'hideSeenPosts',
  FEED_FILTER: 'feedFilter',
};

const LOCAL_STORAGE_KEYS = {
  SEEN_POSTS: 'seenPosts',
};

const DEFAULT_SETTINGS = {
  [STORAGE_KEYS.ENABLED]: true,
  [STORAGE_KEYS.REDIRECT_TO_FRIENDS]: true,
  [STORAGE_KEYS.SINGLE_POST_MODE]: true,
  [STORAGE_KEYS.HIDE_SEEN_POSTS]: true,
  [STORAGE_KEYS.FEED_FILTER]: DEFAULT_FEED_FILTER,
};

const MAX_SEEN_POSTS = 10000;

const PAGER_HIDDEN_ATTR = 'data-fbfo-pager-hidden';
const SEEN_HIDDEN_ATTR = 'data-fbfo-seen-hidden';
const LOADING_HIDDEN_ATTR = 'data-fbfo-loading-hidden';
const SIDEBAR_HIDDEN_ATTR = 'data-fbfo-sidebar-hidden';
const POST_ID_ATTR = 'data-fbfo-post-id';
const ACTIVE_POST_ATTR = 'data-fbfo-active-post';
const WIDE_ANCESTOR_ATTR = 'data-fbfo-wide-ancestor';
const WIDE_CARD_ATTR = 'data-fbfo-wide-card';
const WIDE_SLOT_ATTR = 'data-fbfo-slot';
const TEXT_SCALE_ATTR = 'data-fbfo-text-scale';

const VIRTUALIZED_SELECTOR = '[data-virtualized="true"]';
const LOADING_STATE_SELECTOR = '[data-visualcompletion="loading-state"]';

/** Selectors that match individual feed post containers across Facebook A/B variants. */
const POST_CONTAINER_SELECTORS = [
  '[data-focus="feed_story"]',
  '[aria-posinset]',
  '[role="feed"] > div',
  '[data-pagelet^="FeedUnit"]',
];

const RULES = {
  FACEBOOK_HOSTS,
  FRIENDS_FILTER_PARAM,
  FRIENDS_FILTER_VALUE,
  FEED_FILTERS,
  DEFAULT_FEED_FILTER,
  FRIENDS_SORT_PARAM,
  FRIENDS_SORT_VALUE,
  HOME_PATHS,
  NON_HOME_QUERY_PARAMS,
  STORAGE_KEYS,
  LOCAL_STORAGE_KEYS,
  DEFAULT_SETTINGS,
  MAX_SEEN_POSTS,
  PAGER_HIDDEN_ATTR,
  SEEN_HIDDEN_ATTR,
  LOADING_HIDDEN_ATTR,
  SIDEBAR_HIDDEN_ATTR,
  POST_ID_ATTR,
  ACTIVE_POST_ATTR,
  WIDE_ANCESTOR_ATTR,
  WIDE_CARD_ATTR,
  WIDE_SLOT_ATTR,
  TEXT_SCALE_ATTR,
  VIRTUALIZED_SELECTOR,
  LOADING_STATE_SELECTOR,
  POST_CONTAINER_SELECTORS,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RULES;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { RULES });
}
