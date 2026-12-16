'use strict';

(() => {
  const { RULES, FEED_URL, POST_ID, CARD_LAYOUT, SINGLE_POST_VIEW } =
    globalThis.FBFO;

  const MESSAGE_GET_STATUS = 'GET_STATUS';
  const MESSAGE_CLOSE_TAB = 'CLOSE_ACTIVE_TAB';
  const MUTATION_SCAN_DELAY_MS = 150;
  const OWN_UI_SELECTOR =
    '#fbfo-pager-bar, #fbfo-empty-notice, #fbfo-help-modal';

  let settings = { ...RULES.DEFAULT_SETTINGS };
  let seenMap = {};
  let observer = null;
  let bodyWaitObserver = null;
  let scanScheduled = false;
  let mutationTimer = null;
  let lastUrl = window.location.href;
  let feedSessionActive = false;
  let pausedForModal = false;

  /**
   * Collects feed post containers inside Facebook's main landmark, supporting
   * multiple Facebook A/B markup variants and structural LCA discovery.
   * @returns {Element[]}
   */
  function getFeedPosts() {
    const root =
      document.querySelector('[role="main"][aria-label="Feeds"]') ||
      document.querySelector('[role="main"]') ||
      document;

    return CARD_LAYOUT.discoverFeedPosts(root, RULES.POST_CONTAINER_SELECTORS);
  }

  const singlePostController = SINGLE_POST_VIEW.createSinglePostController({
    getPosts: getFeedPosts,
    onMarkSeen(postId) {
      if (POST_ID.isSeenInMap(seenMap, postId)) return;
      seenMap = POST_ID.markSeenInMap(seenMap, postId);
      chrome.storage.local.set({
        [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: seenMap,
      });
    },
    onUnmarkSeen(postId) {
      if (!POST_ID.isSeenInMap(seenMap, postId)) return;
      seenMap = POST_ID.unmarkSeenInMap(seenMap, postId);
      chrome.storage.local.set({
        [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: seenMap,
      });
    },
    onToggleSinglePost(enabled) {
      settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE] = enabled;
      chrome.storage.sync.set({
        [RULES.STORAGE_KEYS.SINGLE_POST_MODE]: enabled,
      });
      scheduleScan();
    },
    onToggleHideSeen(enabled) {
      settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS] = enabled;
      chrome.storage.sync.set({
        [RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]: enabled,
      });
      scheduleScan();
    },
    onToggleSidebar(hidden) {
      settings[RULES.STORAGE_KEYS.HIDE_FEEDS_SIDEBAR] = hidden;
      chrome.storage.sync.set({
        [RULES.STORAGE_KEYS.HIDE_FEEDS_SIDEBAR]: hidden,
      });
      scheduleScan();
    },
    onResetSeen() {
      seenMap = {};
      chrome.storage.local.set({
        [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: {},
      });
      scheduleScan();
    },
    onCloseTab() {
      chrome.runtime.sendMessage({ type: MESSAGE_CLOSE_TAB });
    },
  });

  /**
   * Returns true when Facebook changed the URL (e.g. for a post/comments/photo
   * modal) while keeping the Friends feed landmark mounted in the DOM underneath.
   * Does not require `[role="dialog"]` to be mounted yet because Facebook updates
   * `history.pushState` before React mounts the dialog portal.
   * @returns {boolean}
   */
  function isModalOverlayOnFriendsFeed() {
    if (!feedSessionActive) return false;
    const feedsMain = document.querySelector('[role="main"][aria-label="Feeds"]');
    if (!feedsMain || feedsMain.hidden) return false;
    return true;
  }

  /**
   * Scans feed containers and syncs the single-post pager and seen-post filter.
   */
  function scanFeed() {
    scanScheduled = false;
    if (!settings[RULES.STORAGE_KEYS.ENABLED]) return;
    if (pausedForModal) return;
    if (!FEED_URL.isFriendsFeedUrl(window.location.href)) return;

    const posts = getFeedPosts();
    singlePostController.sync(posts, {
      singlePostMode: Boolean(settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE]),
      hideSeenPosts: Boolean(settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]),
      hideFeedsSidebar: Boolean(settings[RULES.STORAGE_KEYS.HIDE_FEEDS_SIDEBAR]),
      seenMap,
    });
  }

  /**
   * Debounces feed scans to the next animation frame.
   */
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    window.requestAnimationFrame(scanFeed);
  }

  /**
   * Debounces MutationObserver scans so busy Facebook renders do not
   * re-scan on every animation frame.
   */
  function scheduleMutationScan() {
    if (mutationTimer !== null) return;
    mutationTimer = window.setTimeout(() => {
      mutationTimer = null;
      scheduleScan();
    }, MUTATION_SCAN_DELAY_MS);
  }

  /**
   * Returns true if a MutationRecord came from our own injected UI elements.
   * @param {MutationRecord} record
   * @returns {boolean}
   */
  function isOwnUiMutation(record) {
    const target = record.target;
    if (!target || target.nodeType !== 1) return false;
    return Boolean(target.closest(OWN_UI_SELECTOR));
  }

  /**
   * Stops watching DOM mutations (including any early documentElement watcher).
   */
  function stopObserver() {
    if (mutationTimer !== null) {
      window.clearTimeout(mutationTimer);
      mutationTimer = null;
    }
    if (bodyWaitObserver) {
      bodyWaitObserver.disconnect();
      bodyWaitObserver = null;
    }
    if (!observer) return;
    observer.disconnect();
    observer = null;
  }

  /**
   * Starts watching DOM mutations for newly loaded feed posts and SPA route changes.
   * If `document.body` does not exist yet at `document_start`, watches
   * `document.documentElement` so observation begins the instant `body` mounts
   * without waiting for `DOMContentLoaded`.
   */
  function startObserver() {
    if (observer) return;

    if (!document.body) {
      if (bodyWaitObserver || !document.documentElement) return;
      bodyWaitObserver = new MutationObserver(() => {
        if (!document.body) return;
        bodyWaitObserver.disconnect();
        bodyWaitObserver = null;
        startObserver();
        scheduleScan();
      });
      bodyWaitObserver.observe(document.documentElement, { childList: true });
      return;
    }

    observer = new MutationObserver((records) => {
      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        applyState();
        return;
      }

      if (pausedForModal) {
        if (!isModalOverlayOnFriendsFeed()) {
          applyState();
        }
        return;
      }

      const hasExternalMutation = records.some((r) => !isOwnUiMutation(r));
      if (!hasExternalMutation) return;

      scheduleMutationScan();
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * Applies current settings to the active Facebook URL: redirects Home to
   * Friends when enabled, runs the Friends feed viewer, or tears down UI.
   */
  function applyState() {
    const enabled = settings[RULES.STORAGE_KEYS.ENABLED];
    const redirectToFriends = settings[RULES.STORAGE_KEYS.REDIRECT_TO_FRIENDS];

    if (!enabled) {
      feedSessionActive = false;
      pausedForModal = false;
      stopObserver();
      singlePostController.destroy();
      return;
    }

    if (redirectToFriends && FEED_URL.isHomeFeedUrl(window.location.href)) {
      window.location.replace(FEED_URL.buildFriendsFeedUrl(window.location.href));
      return;
    }

    if (FEED_URL.isFriendsFeedUrl(window.location.href)) {
      feedSessionActive = true;
      pausedForModal = false;
      startObserver();
      scheduleScan();
      return;
    }

    if (isModalOverlayOnFriendsFeed()) {
      pausedForModal = true;
      startObserver();
      return;
    }

    feedSessionActive = false;
    pausedForModal = false;
    stopObserver();
    singlePostController.destroy();
  }

  /**
   * Handles SPA navigation events inside Facebook.
   */
  function handleRouteChange() {
    if (window.location.href === lastUrl) return;
    lastUrl = window.location.href;
    applyState();
  }

  let syncLoaded = false;
  let localLoaded = false;

  function onStorageReady() {
    if (!syncLoaded || !localLoaded) return;
    applyState();
  }

  chrome.storage.sync.get(RULES.DEFAULT_SETTINGS, (stored) => {
    settings = { ...RULES.DEFAULT_SETTINGS, ...stored };
    syncLoaded = true;
    onStorageReady();
  });

  chrome.storage.local.get(
    { [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: {} },
    (stored) => {
      seenMap = stored[RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS] || {};
      localLoaded = true;
      onStorageReady();
    },
  );

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync') {
      const keys = Object.values(RULES.STORAGE_KEYS);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        if (changes[key]) {
          settings[key] = changes[key].newValue;
        }
      }
      applyState();
      return;
    }

    if (
      areaName === 'local' &&
      changes[RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]
    ) {
      seenMap = changes[RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS].newValue || {};
      scheduleScan();
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== MESSAGE_GET_STATUS) return false;

    sendResponse({
      isFriendsFeed: FEED_URL.isFriendsFeedUrl(window.location.href),
      seenCount: Object.keys(seenMap).length,
      enabled: settings[RULES.STORAGE_KEYS.ENABLED],
    });
    return false;
  });

  document.addEventListener('DOMContentLoaded', applyState);
  window.addEventListener('popstate', handleRouteChange);

  if (
    window.navigation &&
    typeof window.navigation.addEventListener === 'function'
  ) {
    window.navigation.addEventListener('navigatesuccess', handleRouteChange);
  }
})();
