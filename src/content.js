'use strict';

(() => {
  const { RULES, FEED_URL, POST_ID, CARD_LAYOUT, OVERLAY_UI, SINGLE_POST_VIEW } =
    globalThis.FBFO;

  const MESSAGE_GET_STATUS = 'GET_STATUS';
  const MESSAGE_RESUME_FOLIO = 'RESUME_FOLIO';
  const MESSAGE_CLOSE_TAB = 'CLOSE_ACTIVE_TAB';
  const TAB_PAUSED_KEY = 'fbfo_tab_paused';
  const MUTATION_SCAN_DELAY_MS = 150;
  const OWN_UI_SELECTOR =
    '#fbfo-pager-bar, #fbfo-launcher-btn, #fbfo-empty-notice, #fbfo-help-modal';

  let settings = { ...RULES.DEFAULT_SETTINGS };
  let seenMap = {};
  let observer = null;
  let bodyWaitObserver = null;
  let scanScheduled = false;
  let mutationTimer = null;
  let lastUrl = window.location.href;
  let feedSessionActive = false;
  let pausedForModal = false;

  function isTabPaused() {
    try {
      return window.sessionStorage.getItem(TAB_PAUSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  function setTabPaused(paused) {
    try {
      if (paused) {
        window.sessionStorage.setItem(TAB_PAUSED_KEY, '1');
      } else {
        window.sessionStorage.removeItem(TAB_PAUSED_KEY);
      }
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }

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

  const launcher = OVERLAY_UI.createFolioLauncher(() => {
    setTabPaused(false);
    const updates = {};
    if (!settings[RULES.STORAGE_KEYS.ENABLED]) {
      settings[RULES.STORAGE_KEYS.ENABLED] = true;
      updates[RULES.STORAGE_KEYS.ENABLED] = true;
    }
    if (!settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE]) {
      settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE] = true;
      updates[RULES.STORAGE_KEYS.SINGLE_POST_MODE] = true;
    }
    if (Object.keys(updates).length > 0) {
      chrome.storage.sync.set(updates);
    }
    if (FEED_URL.isFolioFeedUrl(window.location.href)) {
      applyState();
      return;
    }
    window.location.assign(
      FEED_URL.buildFeedUrl(
        window.location.href,
        settings[RULES.STORAGE_KEYS.FEED_FILTER],
      ),
    );
  });

  const singlePostController = SINGLE_POST_VIEW.createSinglePostController({
    getPosts: getFeedPosts,
    onMarkSeen(postIds) {
      const list = Array.isArray(postIds) ? postIds : postIds ? [postIds] : [];
      if (list.length === 0) return;
      if (list.every((id) => POST_ID.isSeenInMap(seenMap, id))) return;
      seenMap = POST_ID.markManySeenInMap(seenMap, list);
      chrome.storage.local.set({
        [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: seenMap,
      });
    },
    onUnmarkSeen(postIds) {
      const list = Array.isArray(postIds) ? postIds : postIds ? [postIds] : [];
      if (!POST_ID.isAnySeenInMap(seenMap, list)) return;
      seenMap = POST_ID.unmarkManySeenInMap(seenMap, list);
      chrome.storage.local.set({
        [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: seenMap,
      });
    },
    onToggleSinglePost(enabled) {
      if (!enabled) {
        setTabPaused(true);
        if (FEED_URL.isFolioFeedUrl(window.location.href)) {
          window.location.assign(`${window.location.origin}/`);
          return;
        }
        applyState();
        return;
      }
      setTabPaused(false);
      settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE] = true;
      chrome.storage.sync.set({
        [RULES.STORAGE_KEYS.SINGLE_POST_MODE]: true,
      });
      applyState();
    },
    onToggleHideSeen(enabled) {
      settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS] = enabled;
      chrome.storage.sync.set({
        [RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]: enabled,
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
   * Returns true when Facebook opened a post/comments/photo modal URL while
   * keeping the Friends feed landmark visibly mounted underneath.
   * Navigating to a profile, Settings, Groups, etc. returns false so Folio
   * immediately steps aside.
   * @returns {boolean}
   */
  function isModalOverlayOnFriendsFeed() {
    if (!feedSessionActive) return false;
    if (!FEED_URL.isPostOrMediaModalUrl(window.location.href)) return false;
    const feedsMain = document.querySelector('[role="main"][aria-label="Feeds"]');
    if (!feedsMain || feedsMain.hidden) return false;
    const rect = feedsMain.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /**
   * Scans feed containers and syncs the single-post pager and seen-post filter.
   */
  function scanFeed() {
    scanScheduled = false;
    if (!settings[RULES.STORAGE_KEYS.ENABLED]) return;
    if (isTabPaused() || pausedForModal) return;
    if (!FEED_URL.isFolioFeedUrl(window.location.href)) return;

    const posts = getFeedPosts();
    singlePostController.sync(posts, {
      singlePostMode: Boolean(settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE]),
      hideSeenPosts: Boolean(settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]),
      feedFilter:
        FEED_URL.getFeedFilterFromUrl(window.location.href) ||
        FEED_URL.normalizeFeedFilter(settings[RULES.STORAGE_KEYS.FEED_FILTER]),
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
   */
  function startObserver() {
    if (observer) return;

    if (!document.body) {
      if (bodyWaitObserver || !document.documentElement) return;
      bodyWaitObserver = new MutationObserver(() => {
        if (!document.body) return;
        bodyWaitObserver.disconnect();
        bodyWaitObserver = null;
        applyState();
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
   * Ensures the collapsed 48px owl launcher appears as soon as `document.body` exists.
   */
  function showLauncherWhenReady() {
    if (document.body) {
      launcher.show();
      return;
    }
    if (bodyWaitObserver || !document.documentElement) return;
    bodyWaitObserver = new MutationObserver(() => {
      if (!document.body) return;
      bodyWaitObserver.disconnect();
      bodyWaitObserver = null;
      applyState();
    });
    bodyWaitObserver.observe(document.documentElement, { childList: true });
  }

  /**
   * Applies current settings to the active Facebook URL:
   * - Folio Mode (full vertical pill) on the Friends feed when active
   * - Normal Facebook (single 48px owl launcher) when paused or on other pages
   */
  function applyState() {
    if (!syncLoaded || !localLoaded) return;

    const enabled = settings[RULES.STORAGE_KEYS.ENABLED];
    const redirectToFriends = settings[RULES.STORAGE_KEYS.REDIRECT_TO_FRIENDS];
    const singlePostMode = settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE];

    if (!enabled || isTabPaused() || !singlePostMode) {
      feedSessionActive = false;
      pausedForModal = false;
      stopObserver();
      singlePostController.destroy();
      showLauncherWhenReady();
      return;
    }

    if (redirectToFriends && FEED_URL.isHomeFeedUrl(window.location.href)) {
      window.location.replace(
        FEED_URL.buildFeedUrl(
          window.location.href,
          settings[RULES.STORAGE_KEYS.FEED_FILTER],
        ),
      );
      return;
    }

    if (FEED_URL.isFolioFeedUrl(window.location.href)) {
      feedSessionActive = true;
      pausedForModal = false;
      launcher.hide();
      startObserver();
      scheduleScan();
      return;
    }

    if (isModalOverlayOnFriendsFeed()) {
      pausedForModal = true;
      launcher.hide();
      startObserver();
      return;
    }

    feedSessionActive = false;
    pausedForModal = false;
    stopObserver();
    singlePostController.destroy();
    showLauncherWhenReady();
  }

  /**
   * Handles SPA navigation events inside Facebook.
   */
  function handleRouteChange() {
    if (window.location.href === lastUrl) return;
    lastUrl = window.location.href;
    applyState();
  }

  /**
   * When the user explicitly clicks Facebook's Home / "f" logo inside the top
   * navigation bar, pause Folio for this tab so Home opens normally instead of
   * bouncing them back to the Friends feed.
   */
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      const link = target.closest('a[href]');
      if (!link) return;
      if (!link.closest('[role="banner"]')) return;
      if (FEED_URL.isHomeFeedUrl(link.href)) {
        setTabPaused(true);
      }
    },
    true,
  );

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
      if (
        changes[RULES.STORAGE_KEYS.ENABLED]?.newValue === true ||
        changes[RULES.STORAGE_KEYS.SINGLE_POST_MODE]?.newValue === true
      ) {
        setTabPaused(false);
      }
      if (
        changes[RULES.STORAGE_KEYS.FEED_FILTER] &&
        settings[RULES.STORAGE_KEYS.ENABLED] &&
        !isTabPaused() &&
        FEED_URL.isFolioFeedUrl(window.location.href)
      ) {
        const nextFilter = FEED_URL.normalizeFeedFilter(
          changes[RULES.STORAGE_KEYS.FEED_FILTER].newValue,
        );
        if (FEED_URL.getFeedFilterFromUrl(window.location.href) !== nextFilter) {
          window.location.assign(
            FEED_URL.buildFeedUrl(window.location.href, nextFilter),
          );
          return;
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
    if (!message) return false;
    if (message.type === MESSAGE_RESUME_FOLIO) {
      setTabPaused(false);
      settings[RULES.STORAGE_KEYS.ENABLED] = true;
      settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE] = true;
      applyState();
      sendResponse({ ok: true });
      return false;
    }
    if (message.type !== MESSAGE_GET_STATUS) return false;

    sendResponse({
      isFriendsFeed: FEED_URL.isFolioFeedUrl(window.location.href),
      paused: isTabPaused(),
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
