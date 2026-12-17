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
const HYDRATION_TIMEOUT_MS = 700;
const INITIAL_CHECK_MIN_MS = 1500;
const INITIAL_CHECK_TIMEOUT_MS = 2800;
const LOAD_MORE_TIMEOUT_MS = 10000;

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
  let lastActivePostId = null;
  let sessionViewedSet = new WeakSet();
  let sessionViewedIds = new Set();
  let stuckVirtualizedSet = new WeakSet();
  let keptUnseenIds = new Set();
  let lastDirection = 1;
  let atEndCard = false;
  let initialSettled = false;
  let initialCheckInProgress = false;
  let initialCheckMinHold = false;
  let pendingAdvance = false;
  let loadMoreTimedOut = false;
  let hydrationTimer = null;
  let initialCheckTimer = null;
  let initialCheckMinTimer = null;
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
  }

  function clearLoadMoreTimer() {
    if (loadMoreTimer !== null) {
      window.clearTimeout(loadMoreTimer);
      loadMoreTimer = null;
    }
  }

  function clearInitialCheckTimer() {
    if (initialCheckTimer !== null) {
      window.clearTimeout(initialCheckTimer);
      initialCheckTimer = null;
    }
    if (initialCheckMinTimer !== null) {
      window.clearTimeout(initialCheckMinTimer);
      initialCheckMinTimer = null;
    }
  }

  function startInitialCheck() {
    if (initialCheckInProgress || initialSettled) return;
    initialCheckInProgress = true;
    initialCheckMinHold = true;
    pendingAdvance = true;
    requestMorePosts();

    initialCheckMinTimer = window.setTimeout(() => {
      initialCheckMinTimer = null;
      initialCheckMinHold = false;
      render(currentPosts);
    }, INITIAL_CHECK_MIN_MS);

    initialCheckTimer = window.setTimeout(() => {
      initialCheckTimer = null;
      initialCheckInProgress = false;
      initialCheckMinHold = false;
      initialSettled = true;
      pendingAdvance = false;
      render(currentPosts);
    }, INITIAL_CHECK_TIMEOUT_MS);
  }

  function getOrExtractPostId(post) {
    const cached = post.getAttribute(SPV_RULES.POST_ID_ATTR);
    if (cached) return cached;

    const extracted = SPV_POST_ID.extractPostId(post);
    if (extracted) {
      post.setAttribute(SPV_RULES.POST_ID_ATTR, extracted);
    }
    return extracted;
  }

  function buildEntries(posts) {
    return posts.map((el) => {
      const isVirt = SPV_POST_ID.hasVirtualizedPlaceholder(el);
      if (!isVirt) {
        stuckVirtualizedSet.delete(el);
      }
      const isEmpty = SPV_POST_ID.isEmptyPostShell(el);
      const isStuckVirt = isVirt && stuckVirtualizedSet.has(el);
      const postId = getOrExtractPostId(el);
      const seen = SPV_POST_ID.isSeenInMap(currentState.seenMap, postId);
      const viewedThisSession = sessionViewedSet.has(el);
      const eligible =
        !isEmpty &&
        !isStuckVirt &&
        (!currentState.hideSeenPosts || !seen || viewedThisSession);
      return { el, postId, seen, viewedThisSession, isVirt, eligible };
    });
  }

  function watchHydration(postEl) {
    clearHydrationTimer();
    if (!postEl || !SPV_POST_ID.hasVirtualizedPlaceholder(postEl)) return;

    window.dispatchEvent(new Event('scroll'));
    hydrationTimer = window.setTimeout(() => {
      hydrationTimer = null;
      if (
        postEl === activePostEl &&
        SPV_POST_ID.hasVirtualizedPlaceholder(postEl)
      ) {
        stuckVirtualizedSet.add(postEl);
        render(currentPosts);
      }
    }, HYDRATION_TIMEOUT_MS);
  }

  function markActivePostSeen() {
    if (!activePostEl) return;
    const postId = getOrExtractPostId(activePostEl);
    if (!postId) return;
    sessionViewedSet.add(activePostEl);
    sessionViewedIds.add(postId);
    if (!keptUnseenIds.has(postId)) {
      callbacks.onMarkSeen(postId);
    }
  }

  function toggleKeepUnseen() {
    if (!activePostEl) return;
    const postId = getOrExtractPostId(activePostEl);
    if (!postId) return;

    if (keptUnseenIds.has(postId)) {
      keptUnseenIds.delete(postId);
    } else {
      keptUnseenIds.add(postId);
      callbacks.onUnmarkSeen(postId);
    }
    render(currentPosts);
  }

  function scrollToActivePost() {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function requestMorePosts() {
    SPV_LAYOUT.syncLoadingPlaceholders(false, currentState.singlePostMode);
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: 'auto',
    });
  }

  function refreshPostsFromDom() {
    if (typeof callbacks.getPosts === 'function') {
      currentPosts = callbacks.getPosts();
    }
  }

  function loadMoreFromEndCard() {
    refreshPostsFromDom();
    const entries = buildEntries(currentPosts);
    const currentIdx = entries.findIndex((e) => e.el === activePostEl);
    const nextIdx =
      currentIdx !== -1
        ? findNextEligibleIndex(entries, currentIdx)
        : findNearestEligibleIndex(entries, 0);

    if (nextIdx !== -1) {
      activePostEl = entries[nextIdx].el;
      atEndCard = false;
      pendingAdvance = false;
      loadMoreTimedOut = false;
      clearLoadMoreTimer();
      render(currentPosts);
      scrollToActivePost();
      return;
    }

    clearLoadMoreTimer();
    pendingAdvance = true;
    loadMoreTimedOut = false;
    render(currentPosts);
    requestMorePosts();

    loadMoreTimer = window.setTimeout(() => {
      loadMoreTimer = null;
      if (!pendingAdvance) return;
      pendingAdvance = false;
      loadMoreTimedOut = true;
      render(currentPosts);
    }, LOAD_MORE_TIMEOUT_MS);
  }

  function goNext() {
    if (!currentState.singlePostMode) return;
    refreshPostsFromDom();

    const entries = buildEntries(currentPosts);
    if (entries.length === 0) return;

    const currentIdx = entries.findIndex((e) => e.el === activePostEl);
    if (atEndCard) {
      const nextIdx = findNextEligibleIndex(entries, currentIdx);
      if (nextIdx !== -1) {
        activePostEl = entries[nextIdx].el;
        atEndCard = false;
        pendingAdvance = false;
        loadMoreTimedOut = false;
        clearLoadMoreTimer();
        render(currentPosts);
        scrollToActivePost();
      }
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
    pendingAdvance = false;
    loadMoreTimedOut = false;
    render(currentPosts);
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
    markActivePostSeen();
    pendingAdvance = false;
    loadMoreTimedOut = false;
    clearLoadMoreTimer();
    lastDirection = -1;

    const refreshedEntries = buildEntries(currentPosts);
    const prevIdx = findPrevEligibleIndex(refreshedEntries, currentIdx);
    if (prevIdx !== -1) {
      activePostEl = refreshedEntries[prevIdx].el;
      render(currentPosts);
      scrollToActivePost();
    }
  }

  const overlayUi = SPV_UI.createOverlayUi({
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
    onLoadMore: loadMoreFromEndCard,
    onShowSeenFromEnd: () => {
      atEndCard = false;
      loadMoreTimedOut = false;
      callbacks.onToggleHideSeen(false);
    },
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
    if (activeIdx === -1 && lastActivePostId) {
      const byId = entries.findIndex((e) => e.postId === lastActivePostId);
      if (byId !== -1) {
        activeIdx = byId;
        activePostEl = entries[byId].el;
      }
    }

    if (pendingAdvance && activeIdx !== -1) {
      const nextAfterPending = findNextEligibleIndex(entries, activeIdx);
      if (nextAfterPending !== -1) {
        activeIdx = nextAfterPending;
        activePostEl = entries[activeIdx].el;
        atEndCard = false;
        pendingAdvance = false;
        loadMoreTimedOut = false;
        clearLoadMoreTimer();
        scrollToActivePost();
      }
    } else if (pendingAdvance && activeIdx === -1) {
      const firstNew = findNearestEligibleIndex(entries, 0);
      if (firstNew !== -1) {
        activeIdx = firstNew;
        activePostEl = entries[activeIdx].el;
        atEndCard = false;
        pendingAdvance = false;
        loadMoreTimedOut = false;
        clearLoadMoreTimer();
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

    if (activeIdx !== -1 && !initialCheckMinHold) {
      initialSettled = true;
      initialCheckInProgress = false;
      clearInitialCheckTimer();
    }

    if (activeIdx !== -1 && entries[activeIdx].postId) {
      lastActivePostId = entries[activeIdx].postId;
      if (!entries[activeIdx].seen) {
        sessionViewedSet.add(entries[activeIdx].el);
        sessionViewedIds.add(entries[activeIdx].postId);
      }
    }

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.SEEN_HIDDEN_ATTR);
      if (i === activeIdx) {
        SPV_LAYOUT.removeAttrIfPresent(entry.el, SPV_RULES.PAGER_HIDDEN_ATTR);
        SPV_LAYOUT.setAttrIfChanged(entry.el, SPV_RULES.ACTIVE_POST_ATTR, 'true');
      } else {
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
    const isKeptUnseen = Boolean(activePostId && keptUnseenIds.has(activePostId));
    const allLoadedSeen = activeIdx === -1 && entries.length > 0;
    const isInitialChecking =
      (initialCheckInProgress && initialCheckMinHold) ||
      (allLoadedSeen && !atEndCard && !initialSettled && currentState.hideSeenPosts);
    if (isInitialChecking && !initialCheckInProgress) {
      startInitialCheck();
    }

    const showEndCard = isInitialChecking || atEndCard || allLoadedSeen;

    overlayUi.syncBar({
      singlePostMode: true,
      hideSeenPosts: currentState.hideSeenPosts,
      seenCount,
      pendingAdvance: pendingAdvance || isInitialChecking,
      atEndCard: showEndCard && !isInitialChecking,
      activePos: activeEligiblePos,
      totalEligible: eligibleEntries.length,
      activeIsSeen: showEndCard ? false : Boolean(activeEntry && activeEntry.seen),
      activeHasId: showEndCard ? false : Boolean(activePostId),
      isKeptUnseen: showEndCard ? false : isKeptUnseen,
    });

    SPV_LAYOUT.syncLoadingPlaceholders(
      !(pendingAdvance || isInitialChecking),
      true,
      posts,
    );
    SPV_LAYOUT.syncWideLayout(showEndCard ? null : activePostEl);
    watchHydration(showEndCard ? null : activePostEl);

    if (isInitialChecking) {
      overlayUi.syncEndCard(true, {
        checking: true,
        title: 'Checking for new posts\u2026',
        subtitle: 'Skipping posts you\u2019ve already seen.',
      });
    } else if (showEndCard) {
      const hasMoreReady =
        activeIdx !== -1 && findNextEligibleIndex(entries, activeIdx) !== -1;
      const checkedCount = sessionViewedIds.size;
      const noun = checkedCount === 1 ? 'post' : 'posts';
      let subtitle;
      if (hasMoreReady) {
        subtitle = 'More posts are ready if you want to keep reading.';
      } else if (loadMoreTimedOut) {
        subtitle = 'No newer posts loaded — you really are caught up.';
      } else if (checkedCount > 0) {
        subtitle = `You checked ${checkedCount} ${noun} this visit. Good time to step away.`;
      } else {
        subtitle = 'Every loaded post is already seen. Good time to step away.';
      }
      overlayUi.syncEndCard(true, {
        checking: false,
        title: 'You\u2019re all caught up',
        subtitle,
        loading: pendingAdvance,
        hasMoreReady,
        canShowSeen: currentState.hideSeenPosts && activeIdx === -1,
        hint: activeIdx !== -1 ? 'Press \u2190 to return to the last post.' : '',
      });
    } else {
      overlayUi.syncEndCard(false, {});
    }
  }

  function sync(posts, state) {
    const turningHideSeenOn =
      !currentState.hideSeenPosts && Boolean(state.hideSeenPosts);
    if (turningHideSeenOn) {
      sessionViewedSet = new WeakSet();
      atEndCard = false;
      loadMoreTimedOut = false;
      lastDirection = 1;
    }
    currentPosts = posts;
    currentState = state;
    ensureKeyListener();
    render(posts);
  }

  function destroy() {
    clearHydrationTimer();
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
    lastActivePostId = null;
    sessionViewedSet = new WeakSet();
    sessionViewedIds.clear();
    stuckVirtualizedSet = new WeakSet();
    keptUnseenIds.clear();
    atEndCard = false;
    initialSettled = false;
    initialCheckInProgress = false;
    initialCheckMinHold = false;
    pendingAdvance = false;
    loadMoreTimedOut = false;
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
  isEditableTarget,
  findNextEligibleIndex,
  findPrevEligibleIndex,
  findNearestEligibleIndex,
  findCardSections: SPV_LAYOUT.findCardSections,
  findBodySplit: SPV_LAYOUT.findBodySplit,
  createSinglePostController,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SINGLE_POST_VIEW;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { SINGLE_POST_VIEW });
}
