'use strict';

const SPV_RULES =
  typeof module !== 'undefined' && module.exports
    ? require('./rules')
    : globalThis.FBFO.RULES;

const SPV_POST_ID =
  typeof module !== 'undefined' && module.exports
    ? require('./post-id')
    : globalThis.FBFO.POST_ID;

const SPV_LAYOUT =
  typeof module !== 'undefined' && module.exports
    ? require('./card-layout')
    : globalThis.FBFO.CARD_LAYOUT;

const SPV_UI =
  typeof module !== 'undefined' && module.exports
    ? require('./overlay-ui')
    : globalThis.FBFO.OVERLAY_UI;

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const SINGLE_POST_BODY_CLASS = 'fbfo-single-post-mode';
const LAST_POST_IDS_KEY = 'fbfo_last_active_post_ids';
const HYDRATION_TIMEOUT_MS = 700;
const BOOT_LOAD_TIMEOUT_MS = 2200;
const INITIAL_CHECK_TIMEOUT_MS = 1800;
const LOAD_MORE_TIMEOUT_MS = 4000;

const EMPTY_CHECK_MESSAGES = [
  'Facebook has nothing else for you now.',
  'Still nothing. Pulling the lever will not make your friends post faster.',
  'Nothing yet. B.F. Skinner is taking notes.',
  'Still empty. You are officially a lab rat now.',
  'No dopamine pellets left in the hopper.',
  'Your friends are outside living their lives. You should try it.',
  'Zero posts. Close the tab and go touch grass.',
  'Still zero. I am out of jokes and Facebook is out of posts.',
];

/**
 * Maps a KeyboardEvent key/code to a Folio action name, or null if unhandled.
 * Destructive actions (Reset seen, Close tab) intentionally have no hotkey.
 * @param {{ key?: string, code?: string, altKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean }} event
 * @param {boolean} singlePostMode
 * @returns {'next' | 'prev' | 'keep-unseen' | 'toggle-hide-seen' | 'toggle-sidebar' | 'toggle-mode' | null}
 */
function resolveHotkeyAction(event, singlePostMode) {
  if (!event || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }

  const lower = String(event.key || '').toLowerCase();
  if (lower === 'f') return 'toggle-mode';
  if (lower === 'h') return 'toggle-hide-seen';

  if (!singlePostMode) return null;

  if (event.key === 'ArrowRight' || event.key === ' ' || event.code === 'Space') {
    return 'next';
  }
  if (event.key === 'ArrowLeft') return 'prev';
  if (lower === 'u') return 'keep-unseen';

  return null;
}

/**
 * Returns true when a keyboard event originated inside a text input, textarea,
 * select, contenteditable node, or ARIA textbox (such as Facebook comment boxes).
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isEditableTarget(target) {
  let node = target;
  while (node && node.nodeType === 1) {
    if (EDITABLE_TAGS.has(node.tagName)) return true;
    if (node.isContentEditable) return true;
    const contentEditable =
      typeof node.getAttribute === 'function'
        ? node.getAttribute('contenteditable')
        : null;
    if (contentEditable === '' || contentEditable === 'true') return true;
    const role =
      typeof node.getAttribute === 'function' ? node.getAttribute('role') : null;
    if (role === 'textbox' || role === 'combobox') return true;
    node = node.parentNode || null;
  }
  return false;
}

/**
 * Finds the next index strictly after `fromIndex` where `items[i]` is eligible.
 * @param {Array<{ eligible: boolean }>} items
 * @param {number} fromIndex
 * @returns {number}
 */
function findNextEligibleIndex(items, fromIndex) {
  const start = Math.max(0, fromIndex + 1);
  for (let i = start; i < items.length; i += 1) {
    if (items[i].eligible) return i;
  }
  return -1;
}

/**
 * Finds the previous index strictly before `fromIndex` where `items[i]` is eligible.
 * @param {Array<{ eligible: boolean }>} items
 * @param {number} fromIndex
 * @returns {number}
 */
function findPrevEligibleIndex(items, fromIndex) {
  const start = Math.min(items.length - 1, fromIndex - 1);
  for (let i = start; i >= 0; i -= 1) {
    if (items[i].eligible) return i;
  }
  return -1;
}

function pauseMediaInEl(el) {
  if (!el || typeof el.querySelectorAll !== 'function') return;
  const media = el.querySelectorAll('video, audio');
  for (let i = 0; i < media.length; i += 1) {
    if (typeof media[i].pause === 'function' && !media[i].paused) {
      try {
        media[i].pause();
      } catch {
        // Ignore playback pause errors on detached or restricted media nodes.
      }
    }
  }
}

/**
 * Finds the first eligible entry whose candidate `postIds` intersect `savedIds`.
 * Respects `eligible` so returning from a Reel or reloading restores your exact
 * spot in both Hide-Seen and Show-Seen modes without resurrecting skipped posts.
 * @param {Array<{ eligible: boolean, postIds?: string[] }>} entries
 * @param {string[]} savedIds
 * @returns {number}
 */
function findSavedPostIndex(entries, savedIds) {
  if (!Array.isArray(savedIds) || savedIds.length === 0) return -1;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || !entry.eligible || !Array.isArray(entry.postIds)) continue;
    if (entry.postIds.some((id) => savedIds.includes(id))) {
      return i;
    }
  }
  return -1;
}

function readSavedPostIds() {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    const raw = window.sessionStorage.getItem(LAST_POST_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x) : [];
  } catch {
    return [];
  }
}

function writeSavedPostIds(postIds) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!Array.isArray(postIds) || postIds.length === 0) return;
    const serialized = JSON.stringify(postIds);
    if (window.sessionStorage.getItem(LAST_POST_IDS_KEY) !== serialized) {
      window.sessionStorage.setItem(LAST_POST_IDS_KEY, serialized);
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

/**
 * Finds the nearest eligible index starting at `preferredIndex` (forward first,
 * then backward).
 * @param {Array<{ eligible: boolean }>} items
 * @param {number} preferredIndex
 * @returns {number}
 */
function findNearestEligibleIndex(items, preferredIndex) {
  const clamped = Math.max(0, Math.min(items.length - 1, preferredIndex));
  for (let i = clamped; i < items.length; i += 1) {
    if (items[i].eligible) return i;
  }
  for (let i = clamped - 1; i >= 0; i -= 1) {
    if (items[i].eligible) return i;
  }
  return -1;
}

/**
 * Finds the first eligible post not yet viewed this session, strictly after
 * `activeIdx` when valid or starting at index 0 when `activeIdx === -1`.
 * @param {Array<{ eligible: boolean, viewedThisSession?: boolean }>} items
 * @param {number} activeIdx
 * @returns {number}
 */
function findIncomingPostIndex(items, activeIdx) {
  const start = activeIdx !== -1 ? Math.max(0, activeIdx + 1) : 0;
  for (let i = start; i < items.length; i += 1) {
    if (items[i].eligible && !items[i].viewedThisSession) return i;
  }
  return -1;
}

/**
 * Counts eligible posts that are neither previously seen nor viewed this session,
 * optionally excluding the currently displayed post.
 * @param {Array<{ el?: Element, eligible: boolean, seen?: boolean, viewedThisSession?: boolean }>} entries
 * @param {Element | null} [excludeEl]
 * @returns {number}
 */
function countUnreadEligible(entries, excludeEl = null) {
  let count = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (
      e &&
      e.eligible &&
      (!excludeEl || e.el !== excludeEl) &&
      !e.seen &&
      !e.viewedThisSession
    ) {
      count += 1;
    }
  }
  return count;
}

function isNodeVisuallyVisible(el, minW, minH) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (typeof el.closest === 'function' && el.closest('[data-visualcompletion="loading-state"]')) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= minW || rect.height <= minH) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0'
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true when an active post container has no visible rendered content
 * (virtualized placeholder, empty shell, ad-blocked/collapsed card, or
 * screen-reader-only text with zero visible layout boxes).
 * @param {Element | null | undefined} postEl
 * @returns {boolean}
 */
function isPostVisuallyBlank(postEl) {
  if (!postEl) return true;
  if (SPV_POST_ID.hasVirtualizedPlaceholder(postEl)) return true;
  if (SPV_POST_ID.isEmptyPostShell(postEl)) return true;

  if (typeof postEl.querySelectorAll === 'function') {
    const media = postEl.querySelectorAll('img, video, iframe, canvas');
    for (let i = 0; i < media.length; i += 1) {
      if (isNodeVisuallyVisible(media[i], 16, 16)) return false;
    }

    const contentNodes = postEl.querySelectorAll(
      '[data-ad-rendering-role], a[href], span[dir="auto"]',
    );
    for (let i = 0; i < contentNodes.length; i += 1) {
      const node = contentNodes[i];
      if (!String(node.textContent || '').trim()) continue;
      if (isNodeVisuallyVisible(node, 4, 10)) return false;
    }
    return true;
  }

  return String(postEl.innerText || '').trim().length === 0;
}

const FEED_DISPLAY_LABELS = {
  all: 'All feeds',
  favorites: 'Favorites feed',
  friends: 'Friends feed',
  groups: 'Groups feed',
  pages: 'Pages feed',
};

function formatFeedLabel(feedFilter) {
  const key = String(feedFilter || '').toLowerCase();
  return FEED_DISPLAY_LABELS[key] || FEED_DISPLAY_LABELS.all;
}

/**
 * Resolves the exact end/status card view-model from controller state so every
 * loading, arrival, unloaded-post, and caught-up case is mutually exclusive.
 * @param {{
 *   entriesCount: number,
 *   activeIdx: number,
 *   feedFilter?: string,
 *   postNumber?: number | null,
 *   postUrl?: string | null,
 *   atEndCard: boolean,
 *   isBootLoading: boolean,
 *   isInitialChecking: boolean,
 *   isLoadingPost?: boolean,
 *   isUnloadedPost: boolean,
 *   pendingAdvance: boolean,
 *   loadMoreTimedOut: boolean,
 *   emptyCheckStreak?: number,
 *   checkedCount: number,
 *   seenCount: number,
 * }} state
 * @returns {{ show: boolean, checking?: boolean, loading?: boolean, unloadedPost?: boolean, feedLabel?: string, postUrl?: string | null, title?: string, subtitle?: string, hint?: string }}
 */
function resolveEndCardState(state) {
  const {
    entriesCount,
    activeIdx,
    feedFilter,
    postNumber = null,
    postUrl = null,
    atEndCard,
    isBootLoading,
    isInitialChecking,
    isLoadingPost = false,
    isUnloadedPost,
    pendingAdvance,
    loadMoreTimedOut,
    emptyCheckStreak = 0,
    checkedCount,
    seenCount,
  } = state;

  const feedLabel = formatFeedLabel(feedFilter);

  if (isBootLoading || isInitialChecking) {
    return {
      show: true,
      checking: true,
      loading: false,
      unloadedPost: false,
      feedLabel,
      title: 'Loading\u2026',
      subtitle: '',
      hint: '',
    };
  }

  const allLoadedSeen = activeIdx === -1 && entriesCount > 0;
  if (!atEndCard && !allLoadedSeen) {
    if (isLoadingPost && activeIdx !== -1) {
      return {
        show: true,
        checking: false,
        loading: true,
        unloadedPost: false,
        feedLabel,
        title: postNumber ? `Loading post #${postNumber}\u2026` : 'Loading post\u2026',
        subtitle: '',
        hint: '',
      };
    }
    if (isUnloadedPost && activeIdx !== -1) {
      return {
        show: true,
        checking: false,
        loading: false,
        unloadedPost: true,
        feedLabel,
        postUrl,
        title: postNumber ? `Post #${postNumber} didn\u2019t load` : 'This post didn\u2019t load',
        subtitle: 'Facebook left this slot blank.',
        hint: 'Press \u2192 to continue or \u2190 to go back.',
      };
    }
    return { show: false };
  }

  const hint = activeIdx !== -1 ? 'Press \u2190 to return to the last post.' : '';

  if (pendingAdvance) {
    return {
      show: true,
      checking: false,
      loading: true,
      unloadedPost: false,
      feedLabel,
      title: 'Checking for more posts\u2026',
      subtitle: '',
      hint,
    };
  }

  if (loadMoreTimedOut) {
    const msgIdx = Math.min(
      Math.max(0, (emptyCheckStreak || 1) - 1),
      EMPTY_CHECK_MESSAGES.length - 1,
    );
    return {
      show: true,
      checking: false,
      loading: false,
      unloadedPost: false,
      feedLabel,
      title: 'No more posts',
      subtitle: EMPTY_CHECK_MESSAGES[msgIdx],
      hint,
    };
  }

  if (checkedCount > 0) {
    const noun = checkedCount === 1 ? 'post' : 'posts';
    return {
      show: true,
      checking: false,
      loading: false,
      unloadedPost: false,
      feedLabel,
      title: 'You\u2019re all caught up',
      subtitle: `You read ${checkedCount} ${noun} this visit. Good time to touch grass.`,
      hint,
    };
  }

  const emptySubtitle =
    feedLabel === FEED_DISPLAY_LABELS.all
      ? 'Your feed has no posts to show.'
      : `Your ${feedLabel.toLowerCase()} has no posts to show.`;

  if (entriesCount === 0) {
    return {
      show: true,
      checking: false,
      loading: false,
      unloadedPost: false,
      feedLabel,
      title: 'No posts right now',
      subtitle: emptySubtitle,
      hint: '',
    };
  }

  if (seenCount > 0) {
    return {
      show: true,
      checking: false,
      loading: false,
      unloadedPost: false,
      feedLabel,
      title: 'No new posts',
      subtitle: 'Nothing new since your last visit.',
      hint: '',
    };
  }

  return {
    show: true,
    checking: false,
    loading: false,
    unloadedPost: false,
    feedLabel,
    title: 'No posts right now',
    subtitle: emptySubtitle,
    hint: '',
  };
}

/**
 * Creates the in-page single-post viewer controller.
 * @param {{
 *   onMarkSeen: (postId: string) => void,
 *   onUnmarkSeen: (postId: string) => void,
 *   onToggleSinglePost: (enabled: boolean) => void,
 *   onToggleHideSeen: (enabled: boolean) => void,
 *   onToggleSidebar: (hidden: boolean) => void,
 *   onResetSeen: () => void,
 *   onCloseTab: () => void,
 * }} callbacks
 */
function createSinglePostController(callbacks) {
  let activePostEl = null;
  let lastActivePostIds = readSavedPostIds();
  let sessionViewedSet = new WeakSet();
  let sessionViewedIds = new Set();
  let unloadedPostSet = new WeakSet();
  let keptUnseenIds = new Set();
  let lastDirection = 1;
  let atEndCard = false;
  let initialSettled = false;
  let initialCheckInProgress = false;
  let pendingAdvance = false;
  let loadMoreTimedOut = false;
  let emptyCheckStreak = 0;
  let hydrationTimer = null;
  let hydrationWatchedEl = null;
  let bootLoadTimer = null;
  let initialCheckTimer = null;
  let loadMoreTimer = null;
  let currentPosts = [];
  let keyListenerAttached = false;
  let currentState = {
    singlePostMode: true,
    hideSeenPosts: true,
    seenMap: {},
  };

  function clearHydrationTimer() {
    if (hydrationTimer !== null) {
      window.clearTimeout(hydrationTimer);
      hydrationTimer = null;
    }
    hydrationWatchedEl = null;
  }

  function clearLoadMoreTimer() {
    if (loadMoreTimer !== null) {
      window.clearTimeout(loadMoreTimer);
      loadMoreTimer = null;
    }
  }

  function clearBootLoadTimer() {
    if (bootLoadTimer !== null) {
      window.clearTimeout(bootLoadTimer);
      bootLoadTimer = null;
    }
  }

  function startBootLoadTimer() {
    if (bootLoadTimer !== null || initialSettled) return;
    bootLoadTimer = window.setTimeout(() => {
      bootLoadTimer = null;
      refreshPostsFromDom();
      if (currentPosts.length === 0) {
        initialSettled = true;
        atEndCard = true;
      }
      render(currentPosts);
    }, BOOT_LOAD_TIMEOUT_MS);
  }

  function clearInitialCheckTimer() {
    if (initialCheckTimer !== null) {
      window.clearTimeout(initialCheckTimer);
      initialCheckTimer = null;
    }
  }

  function startInitialCheck() {
    if (initialCheckInProgress || initialSettled) return;
    initialCheckInProgress = true;
    pendingAdvance = true;
    requestMorePosts();

    initialCheckTimer = window.setTimeout(() => {
      initialCheckTimer = null;
      initialCheckInProgress = false;
      initialSettled = true;
      pendingAdvance = false;
      refreshPostsFromDom();
      render(currentPosts);
    }, INITIAL_CHECK_TIMEOUT_MS);
  }

  function getOrExtractPostIds(post) {
    const extracted = SPV_POST_ID.extractPostIds(post);
    if (extracted.length > 0) {
      post.setAttribute(SPV_RULES.POST_ID_ATTR, extracted[0]);
      return extracted;
    }
    const cached = post.getAttribute(SPV_RULES.POST_ID_ATTR);
    return cached ? [cached] : [];
  }

  function buildEntries(posts) {
    return posts.map((el) => {
      const isVirt = SPV_POST_ID.hasVirtualizedPlaceholder(el);
      const isEmpty = SPV_POST_ID.isEmptyPostShell(el);
      const postIds = getOrExtractPostIds(el);
      const postId = postIds[0] || null;
      const seen = SPV_POST_ID.isAnySeenInMap(currentState.seenMap, postIds);
      const viewedThisSession = sessionViewedSet.has(el);
      const eligible =
        !isEmpty &&
        (!currentState.hideSeenPosts || !seen || viewedThisSession);
      return { el, postId, postIds, seen, viewedThisSession, isVirt, eligible };
    });
  }

  function watchHydration(postEl) {
    if (!postEl) {
      clearHydrationTimer();
      return;
    }

    if (!isPostVisuallyBlank(postEl)) {
      unloadedPostSet.delete(postEl);
      clearHydrationTimer();
      return;
    }

    if (unloadedPostSet.has(postEl)) {
      clearHydrationTimer();
      return;
    }

    if (hydrationTimer !== null && hydrationWatchedEl === postEl) {
      return;
    }

    clearHydrationTimer();
    hydrationWatchedEl = postEl;
    window.dispatchEvent(new Event('scroll'));
    hydrationTimer = window.setTimeout(() => {
      hydrationTimer = null;
      hydrationWatchedEl = null;
      if (postEl === activePostEl && isPostVisuallyBlank(postEl)) {
        unloadedPostSet.add(postEl);
        render(currentPosts);
      }
    }, HYDRATION_TIMEOUT_MS);
  }

  function markActivePostSeen() {
    if (!activePostEl) return;
    const postIds = getOrExtractPostIds(activePostEl);
    if (postIds.length === 0) return;
    sessionViewedSet.add(activePostEl);
    sessionViewedIds.add(postIds[0]);
    if (!postIds.some((id) => keptUnseenIds.has(id))) {
      callbacks.onMarkSeen(postIds);
    }
  }

  function toggleKeepUnseen() {
    if (!activePostEl) return;
    const postIds = getOrExtractPostIds(activePostEl);
    if (postIds.length === 0) return;

    if (postIds.some((id) => keptUnseenIds.has(id))) {
      for (let i = 0; i < postIds.length; i += 1) {
        keptUnseenIds.delete(postIds[i]);
      }
    } else {
      for (let i = 0; i < postIds.length; i += 1) {
        keptUnseenIds.add(postIds[i]);
      }
      callbacks.onUnmarkSeen(postIds);
    }
    render(currentPosts);
  }

  function scrollToActivePost() {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function requestMorePosts() {
    SPV_LAYOUT.syncLoadingPlaceholders(false, currentState.singlePostMode);
    const scrollBottom = () => {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: 'auto',
      });
    };
    scrollBottom();
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(scrollBottom);
    }
  }

  function refreshPostsFromDom() {
    if (typeof callbacks.getPosts === 'function') {
      currentPosts = callbacks.getPosts();
    }
  }

  function loadMoreFromEndCard(isAuto = false) {
    refreshPostsFromDom();
    const entries = buildEntries(currentPosts);
    const currentIdx = entries.findIndex((e) => e.el === activePostEl);
    const nextIdx = findIncomingPostIndex(entries, currentIdx);

    if (nextIdx !== -1) {
      activePostEl = entries[nextIdx].el;
      atEndCard = false;
      pendingAdvance = false;
      loadMoreTimedOut = false;
      emptyCheckStreak = 0;
      clearLoadMoreTimer();
      clearBootLoadTimer();
      clearInitialCheckTimer();
      initialCheckInProgress = false;
      render(currentPosts);
      scrollToActivePost();
      return;
    }

    clearLoadMoreTimer();
    atEndCard = true;
    pendingAdvance = true;
    loadMoreTimedOut = false;
    render(currentPosts);
    requestMorePosts();

    loadMoreTimer = window.setTimeout(() => {
      loadMoreTimer = null;
      if (!pendingAdvance) return;
      refreshPostsFromDom();
      pendingAdvance = false;
      loadMoreTimedOut = !isAuto;
      if (!isAuto) {
        emptyCheckStreak += 1;
      }
      render(currentPosts);
    }, LOAD_MORE_TIMEOUT_MS);
  }

  function goNext() {
    if (!currentState.singlePostMode) return;
    if (pendingAdvance || initialCheckInProgress) return;
    refreshPostsFromDom();

    const entries = buildEntries(currentPosts);
    const isBootLoading = entries.length === 0 && !initialSettled && !atEndCard;
    if (isBootLoading) return;

    const currentIdx = entries.findIndex((e) => e.el === activePostEl);
    const allLoadedSeen = currentIdx === -1 && entries.length > 0;
    const isEmptySettled = entries.length === 0 && initialSettled;
    if (atEndCard || allLoadedSeen || isEmptySettled) {
      atEndCard = true;
      loadMoreFromEndCard(false);
      return;
    }

    markActivePostSeen();
    lastDirection = 1;

    const refreshedEntries = buildEntries(currentPosts);
    const nextIdx = findNextEligibleIndex(refreshedEntries, currentIdx);

    if (nextIdx !== -1) {
      activePostEl = refreshedEntries[nextIdx].el;
      atEndCard = false;
      pendingAdvance = false;
      loadMoreTimedOut = false;
      clearLoadMoreTimer();
      render(currentPosts);
      scrollToActivePost();
      return;
    }

    atEndCard = true;
    loadMoreFromEndCard(true);
  }

  function goPrev() {
    if (!currentState.singlePostMode) return;
    const entries = buildEntries(currentPosts);
    if (entries.length === 0) return;

    if (atEndCard) {
      atEndCard = false;
      pendingAdvance = false;
      loadMoreTimedOut = false;
      clearLoadMoreTimer();
      render(currentPosts);
      return;
    }

    const currentIdx = entries.findIndex((e) => e.el === activePostEl);
    const prevIdx = findPrevEligibleIndex(entries, currentIdx);
    if (prevIdx === -1) return;

    markActivePostSeen();
    pendingAdvance = false;
    loadMoreTimedOut = false;
    clearLoadMoreTimer();
    lastDirection = -1;

    const refreshedEntries = buildEntries(currentPosts);
    const resolvedPrevIdx = findPrevEligibleIndex(refreshedEntries, currentIdx);
    if (resolvedPrevIdx !== -1) {
      activePostEl = refreshedEntries[resolvedPrevIdx].el;
      render(currentPosts);
      scrollToActivePost();
    }
  }

  const overlayUi = SPV_UI.createOverlayUi({
    onPrev: goPrev,
    onNext: goNext,
    onKeepUnseen: toggleKeepUnseen,
    onToggleHideSeen: () =>
      callbacks.onToggleHideSeen(!currentState.hideSeenPosts),
    onResetSeen: () => {
      keptUnseenIds.clear();
      callbacks.onResetSeen();
    },
    onToggleMode: () =>
      callbacks.onToggleSinglePost(!currentState.singlePostMode),
    onCloseTab: () => {
      if (typeof callbacks.onCloseTab === 'function') callbacks.onCloseTab();
    },
    onLoadMore: () => loadMoreFromEndCard(false),
    onSkipPost: goNext,
  });

  function handleKeyDown(event) {
    if (overlayUi.isHelpOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        overlayUi.setHelpOpen(false);
      }
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (
      event.target &&
      typeof event.target.closest === 'function' &&
      event.target.closest('[role="dialog"]')
    ) {
      return;
    }

    const action = resolveHotkeyAction(event, currentState.singlePostMode);
    if (!action) return;

    event.preventDefault();
    if (action === 'next') goNext();
    else if (action === 'prev') goPrev();
    else if (action === 'keep-unseen') toggleKeepUnseen();
    else if (action === 'toggle-hide-seen') {
      callbacks.onToggleHideSeen(!currentState.hideSeenPosts);
    } else if (action === 'toggle-mode') {
      callbacks.onToggleSinglePost(!currentState.singlePostMode);
    }
  }

  function ensureKeyListener() {
    if (keyListenerAttached) return;
    window.addEventListener('keydown', handleKeyDown, true);
    keyListenerAttached = true;
  }

  function removeKeyListener() {
    if (!keyListenerAttached) return;
    window.removeEventListener('keydown', handleKeyDown, true);
    keyListenerAttached = false;
  }

  function render(posts) {
    const entries = buildEntries(posts);
    const seenCount = Object.keys(currentState.seenMap || {}).length;

    SPV_LAYOUT.syncFeedsSidebar(
      Boolean(currentState.singlePostMode),
      Boolean(currentState.singlePostMode),
    );

    if (!currentState.singlePostMode) {
      clearHydrationTimer();
      clearBootLoadTimer();
      clearInitialCheckTimer();
      clearLoadMoreTimer();
      document.documentElement.classList.remove(SINGLE_POST_BODY_CLASS);
      overlayUi.syncBar({
        singlePostMode: false,
        hideSeenPosts: currentState.hideSeenPosts,
        seenCount,
        pendingAdvance: false,
        activePos: -1,
        totalEligible: 0,
        unreadCount: 0,
        activeIsSeen: false,
        activeHasId: false,
        isKeptUnseen: false,
      });
      overlayUi.syncEndCard(false, {});
      SPV_LAYOUT.syncLoadingPlaceholders(false, false);
      SPV_LAYOUT.syncWideLayout(null);

      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.PAGER_HIDDEN_ATTR);
        SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.ACTIVE_POST_ATTR);

        if (currentState.hideSeenPosts && entry.seen && !entry.viewedThisSession) {
          SPV_LAYOUT.setAttrIfChanged(entry.el, SPV_RULES.SEEN_HIDDEN_ATTR, 'true');
        } else {
          SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.SEEN_HIDDEN_ATTR);
        }
      }
      return;
    }

    document.documentElement.classList.add(SINGLE_POST_BODY_CLASS);

    let activeIdx = entries.findIndex((e) => e.el === activePostEl);
    if (activeIdx === -1 && lastActivePostIds.length > 0) {
      const byId = findSavedPostIndex(entries, lastActivePostIds);
      if (byId !== -1) {
        activeIdx = byId;
        activePostEl = entries[byId].el;
      }
    }

    if (pendingAdvance || atEndCard) {
      const incomingIdx = findIncomingPostIndex(entries, activeIdx);
      if (incomingIdx !== -1) {
        activeIdx = incomingIdx;
        activePostEl = entries[activeIdx].el;
        atEndCard = false;
        pendingAdvance = false;
        loadMoreTimedOut = false;
        emptyCheckStreak = 0;
        clearLoadMoreTimer();
        clearBootLoadTimer();
        clearInitialCheckTimer();
        initialCheckInProgress = false;
        scrollToActivePost();
      }
    }

    if (activeIdx === -1 || !entries[activeIdx].eligible) {
      const preferred = activeIdx === -1 ? 0 : activeIdx;
      const fallbackIdx =
        lastDirection < 0
          ? findPrevEligibleIndex(entries, preferred)
          : findNearestEligibleIndex(entries, preferred);
      const resolvedIdx =
        fallbackIdx !== -1
          ? fallbackIdx
          : findNearestEligibleIndex(entries, preferred);

      activeIdx = resolvedIdx;
      activePostEl = activeIdx !== -1 ? entries[activeIdx].el : null;
    }

    if (activeIdx !== -1 && entries[activeIdx].postIds.length > 0) {
      lastActivePostIds = entries[activeIdx].postIds;
      writeSavedPostIds(lastActivePostIds);
    }

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.SEEN_HIDDEN_ATTR);
      if (i === activeIdx) {
        SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.PAGER_HIDDEN_ATTR);
        SPV_LAYOUT.setAttrIfChanged(entry.el, SPV_RULES.ACTIVE_POST_ATTR, 'true');
      } else {
        pauseMediaInEl(entry.el);
        SPV_LAYOUT.setAttrIfChanged(entry.el, SPV_RULES.PAGER_HIDDEN_ATTR, 'true');
        SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.ACTIVE_POST_ATTR);
      }
    }

    const eligibleEntries = entries.filter((e) => e.eligible);
    const activeEligiblePos =
      activeIdx !== -1
        ? eligibleEntries.findIndex((e) => e.el === entries[activeIdx].el)
        : -1;

    const activeEntry = activeIdx !== -1 ? entries[activeIdx] : null;
    const activePostId = activeEntry ? activeEntry.postId : null;
    const isKeptUnseen = Boolean(
      activeEntry && activeEntry.postIds.some((id) => keptUnseenIds.has(id)),
    );
    const activeIsBlank = Boolean(activePostEl && isPostVisuallyBlank(activePostEl));
    if (activePostEl && !activeIsBlank) {
      unloadedPostSet.delete(activePostEl);
    }
    if (
      activeIdx !== -1 &&
      !activeIsBlank &&
      entries[activeIdx].postIds.length > 0
    ) {
      initialSettled = true;
      initialCheckInProgress = false;
      clearInitialCheckTimer();
    }
    const isUnloadedPost = Boolean(
      activePostEl && activeIsBlank && unloadedPostSet.has(activePostEl),
    );
    const isLoadingPost = Boolean(
      activePostEl && activeIsBlank && !isUnloadedPost,
    );
    const postNumber = activeEligiblePos !== -1 ? activeEligiblePos + 1 : null;
    const postUrl = isUnloadedPost
      ? SPV_POST_ID.extractOpenablePostUrl(activePostEl)
      : null;
    const isBootLoading = entries.length === 0 && !initialSettled && !atEndCard;
    if (isBootLoading) {
      startBootLoadTimer();
    } else {
      clearBootLoadTimer();
    }
    const allLoadedSeen = activeIdx === -1 && entries.length > 0;
    const isInitialChecking =
      allLoadedSeen && !atEndCard && !initialSettled && currentState.hideSeenPosts;
    if (isInitialChecking && !initialCheckInProgress) {
      startInitialCheck();
    }

    const endCardState = resolveEndCardState({
      entriesCount: entries.length,
      activeIdx,
      feedFilter: currentState.feedFilter,
      postNumber,
      postUrl,
      atEndCard,
      isBootLoading,
      isInitialChecking,
      isLoadingPost,
      isUnloadedPost,
      pendingAdvance,
      loadMoreTimedOut,
      emptyCheckStreak,
      checkedCount: sessionViewedIds.size,
      seenCount,
    });
    const showEndCard = endCardState.show;
    const isPostSlotCard = Boolean(isLoadingPost || endCardState.unloadedPost);
    const isBusyCard = Boolean(endCardState.checking || endCardState.loading);
    const isOverlayCard = showEndCard && !isPostSlotCard;

    overlayUi.syncBar({
      singlePostMode: true,
      hideSeenPosts: currentState.hideSeenPosts,
      seenCount,
      pendingAdvance: isOverlayCard && isBusyCard,
      atEndCard: isOverlayCard && !isBusyCard,
      canGoPrev: isOverlayCard ? activeIdx !== -1 : activeEligiblePos > 0,
      activePos: activeEligiblePos,
      totalEligible: eligibleEntries.length,
      unreadCount: countUnreadEligible(
        eligibleEntries,
        showEndCard ? null : activePostEl,
      ),
      activeIsSeen: showEndCard ? false : Boolean(activeEntry && activeEntry.seen),
      activeHasId: showEndCard ? false : Boolean(activePostId),
      isKeptUnseen: showEndCard ? false : isKeptUnseen,
    });

    SPV_LAYOUT.syncLoadingPlaceholders(
      !(pendingAdvance || isInitialChecking),
      true,
      posts,
    );
    if (showEndCard && activePostEl) {
      pauseMediaInEl(activePostEl);
    }
    SPV_LAYOUT.syncWideLayout(showEndCard ? null : activePostEl);
    watchHydration(isOverlayCard ? null : activePostEl);
    overlayUi.syncEndCard(showEndCard, endCardState);
  }

  function sync(posts, state) {
    const turningHideSeenOn =
      !currentState.hideSeenPosts && Boolean(state.hideSeenPosts);
    const turningHideSeenOff =
      Boolean(currentState.hideSeenPosts) && !state.hideSeenPosts;
    if (turningHideSeenOn) {
      sessionViewedSet = new WeakSet();
      atEndCard = false;
      loadMoreTimedOut = false;
      lastDirection = 1;
    }
    currentPosts = posts;
    currentState = state;
    ensureKeyListener();
    if (turningHideSeenOff && (atEndCard || activePostEl === null)) {
      loadMoreFromEndCard();
      return;
    }
    render(posts);
  }

  function destroy() {
    clearHydrationTimer();
    clearBootLoadTimer();
    clearInitialCheckTimer();
    clearLoadMoreTimer();
    removeKeyListener();
    document.documentElement.classList.remove(SINGLE_POST_BODY_CLASS);
    document.documentElement.classList.remove(SPV_LAYOUT.LOADING_MORE_BODY_CLASS);
    document.documentElement.classList.remove(SPV_LAYOUT.SIDEBAR_OPEN_BODY_CLASS);
    overlayUi.destroy();

    const attrs = [
      SPV_RULES.PAGER_HIDDEN_ATTR,
      SPV_RULES.SEEN_HIDDEN_ATTR,
      SPV_RULES.ACTIVE_POST_ATTR,
    ];
    for (let i = 0; i < attrs.length; i += 1) {
      const nodes = document.querySelectorAll(`[${attrs[i]}]`);
      for (let j = 0; j < nodes.length; j += 1) {
        nodes[j].removeAttribute(attrs[i]);
      }
    }

    SPV_LAYOUT.syncLoadingPlaceholders(false, false);
    SPV_LAYOUT.syncFeedsSidebar(false, false);
    SPV_LAYOUT.syncWideLayout(null);

    activePostEl = null;
    lastActivePostIds = readSavedPostIds();
    sessionViewedSet = new WeakSet();
    sessionViewedIds.clear();
    unloadedPostSet = new WeakSet();
    keptUnseenIds.clear();
    atEndCard = false;
    initialSettled = false;
    initialCheckInProgress = false;
    pendingAdvance = false;
    loadMoreTimedOut = false;
    emptyCheckStreak = 0;
    currentPosts = [];
  }

  return {
    sync,
    destroy,
    goNext,
    goPrev,
  };
}

const SINGLE_POST_VIEW = {
  resolveHotkeyAction,
  resolveEndCardState,
  isEditableTarget,
  findNextEligibleIndex,
  findPrevEligibleIndex,
  findNearestEligibleIndex,
  findIncomingPostIndex,
  countUnreadEligible,
  findSavedPostIndex,
  findCardSections: SPV_LAYOUT.findCardSections,
  findBodySplit: SPV_LAYOUT.findBodySplit,
  createSinglePostController,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SINGLE_POST_VIEW;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { SINGLE_POST_VIEW });
}
