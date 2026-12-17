'use strict';

const LAYOUT_RULES =
  typeof module !== 'undefined' && module.exports
    ? require('./rules')
    : globalThis.FBFO.RULES;

const FEEDS_MAIN_SELECTOR = '[role="main"][aria-label="Feeds"]';
const LOADING_MORE_BODY_CLASS = 'fbfo-loading-more';
const SIDEBAR_OPEN_BODY_CLASS = 'fbfo-sidebar-open';

const POST_MARKER_SELECTORS = [
  '[data-ad-rendering-role="like_button"]',
  '[data-ad-rendering-role="comment_button"]',
  '[aria-label^="React with Like"]',
];

/**
 * Computes the lowest common ancestor of two DOM elements inside `root`.
 * @param {Element} a
 * @param {Element} b
 * @param {Element | Document} root
 * @returns {Element | null}
 */
function findLowestCommonAncestor(a, b, root) {
  const ancestorsA = new Set();
  let cur = a;
  while (cur && cur !== root) {
    ancestorsA.add(cur);
    cur = cur.parentElement || cur.parentNode;
  }
  cur = b;
  while (cur && cur !== root) {
    if (ancestorsA.has(cur)) return cur;
    cur = cur.parentElement || cur.parentNode;
  }
  return null;
}

/**
 * Discovers feed post row elements inside `root`.
 * Tries explicit container selectors first, then falls back to structural
 * discovery via the lowest common ancestor of post action markers
 * (e.g. `like_button`), which works across all Facebook A/B markup variants.
 * @param {Element | Document} root
 * @param {string[]} selectors
 * @returns {Element[]}
 */
function discoverFeedPosts(root, selectors) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];

  for (let i = 0; i < selectors.length; i += 1) {
    const matched = root.querySelectorAll(selectors[i]);
    if (matched.length > 0) {
      return Array.from(matched);
    }
  }

  let markers = [];
  let matchedMarkerSelector = '';
  for (let i = 0; i < POST_MARKER_SELECTORS.length; i += 1) {
    const found = root.querySelectorAll(POST_MARKER_SELECTORS[i]);
    if (found.length > 0) {
      markers = Array.from(found);
      matchedMarkerSelector = POST_MARKER_SELECTORS[i];
      break;
    }
  }

  if (markers.length >= 2) {
    const feedList = findLowestCommonAncestor(markers[0], markers[1], root);
    if (feedList && feedList.children) {
      return Array.from(feedList.children).filter((row) => {
        if (typeof row.querySelector !== 'function') return false;
        if (row.querySelector(matchedMarkerSelector)) return true;
        if (row.querySelector(LAYOUT_RULES.VIRTUALIZED_SELECTOR)) return true;
        return false;
      });
    }
  }

  if (markers.length === 1) {
    let cur = markers[0];
    while (cur && cur.parentElement && cur.parentElement !== root) {
      const parent = cur.parentElement;
      if (
        typeof parent.querySelector === 'function' &&
        (parent.querySelector(LAYOUT_RULES.VIRTUALIZED_SELECTOR) ||
          parent.querySelector(LAYOUT_RULES.LOADING_STATE_SELECTOR))
      ) {
        return [cur];
      }
      cur = parent;
    }
  }

  const articles = Array.from(root.querySelectorAll('[role="article"]'));
  return articles.filter((el) => {
    if (el.parentElement && el.parentElement.closest('[role="article"]')) {
      return false;
    }
    if (el.querySelector(`:scope > ${LAYOUT_RULES.LOADING_STATE_SELECTOR}`)) {
      return false;
    }
    return true;
  });
}

const SHORT_TEXT_MAX_CHARS = 140;
const MEDIUM_TEXT_MAX_CHARS = 400;

/**
 * Classifies a text-only post body into a restrained editorial typography tier
 * ('short', 'medium', or 'long'), or returns null if the body has media/links.
 * @param {Element | null | undefined} bodyEl
 * @returns {'short' | 'medium' | 'long' | null}
 */
function classifyTextScale(bodyEl) {
  if (!bodyEl || typeof bodyEl.querySelector !== 'function') return null;

  const msgEl = bodyEl.querySelector('[data-ad-rendering-role="story_message"]');
  if (!msgEl) return null;

  const hasMediaOrCard = Boolean(
    bodyEl.querySelector(
      'img, video, iframe, [data-ad-rendering-role="image"], [data-ad-rendering-role="title"]',
    ),
  );
  if (hasMediaOrCard) return null;

  const len = String(msgEl.textContent || '').trim().length;
  if (len === 0) return null;
  if (len <= SHORT_TEXT_MAX_CHARS) return 'short';
  if (len <= MEDIUM_TEXT_MAX_CHARS) return 'medium';
  return 'long';
}

function findFeedsRoot() {
  return (
    document.querySelector(FEEDS_MAIN_SELECTOR) ||
    document.querySelector('[role="main"]')
  );
}

function setAttrIfChanged(el, name, value) {
  if (el && el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

function removeAttrIfPresent(el, name) {
  if (el && el.hasAttribute(name)) {
    el.removeAttribute(name);
  }
}

/**
 * Locates the three direct sibling sections (header, body, footer) inside a
 * hydrated Facebook feed story so CSS Grid can lay them out side-by-side
 * without reparenting any React-managed DOM nodes.
 * @param {Element | null | undefined} postEl
 * @returns {{ container: Element, headerEl: Element, bodyEl: Element, footerEl: Element } | null}
 */
function findCardSections(postEl) {
  if (!postEl || typeof postEl.querySelector !== 'function') return null;

  const headerMarker = postEl.querySelector(
    '[data-ad-rendering-role="profile_name"]',
  );
  const footerMarker = postEl.querySelector(
    '[data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"]',
  );
  if (!headerMarker || !footerMarker) return null;

  const headerChain = [];
  let node = headerMarker;
  while (node && node !== postEl) {
    headerChain.push(node);
    node = node.parentElement || node.parentNode;
  }
  const headerSet = new Set(headerChain);

  let footerChild = footerMarker;
  let container = footerMarker.parentElement || footerMarker.parentNode;
  while (container && container !== postEl && !headerSet.has(container)) {
    footerChild = container;
    container = container.parentElement || container.parentNode;
  }
  if (!container || !headerSet.has(container)) return null;

  const headerChild = headerChain[headerChain.indexOf(container) - 1];
  if (!headerChild || headerChild === footerChild) return null;

  const children = Array.from(container.children || []);
  const headerIdx = children.indexOf(headerChild);
  const footerIdx = children.indexOf(footerChild);
  if (headerIdx === -1 || footerIdx === -1 || footerIdx - headerIdx !== 2) {
    return null;
  }

  const bodyChild = children[headerIdx + 1];
  if (!bodyChild) return null;

  return {
    container,
    headerEl: headerChild,
    bodyEl: bodyChild,
    footerEl: footerChild,
  };
}

/**
 * Splits a post's `bodyEl` into a text caption branch (`story_message`) and a
 * single media/attachment sibling when both exist, along with the chain of
 * single-child wrappers to unwrap via `display: contents`.
 * Returns null for text-only or media-only posts.
 * @param {Element | null | undefined} bodyEl
 * @returns {{ unwrapEls: Element[], captionEl: Element, mediaEl: Element } | null}
 */
function findBodySplit(bodyEl) {
  if (!bodyEl || typeof bodyEl.querySelector !== 'function') return null;

  const msgMarker = bodyEl.querySelector(
    '[data-ad-rendering-role="story_message"]',
  );
  if (!msgMarker) return null;

  let captionBranch = msgMarker;
  let splitParent = msgMarker.parentElement || msgMarker.parentNode;
  while (splitParent && splitParent !== bodyEl) {
    if ((splitParent.children || []).length >= 2) break;
    captionBranch = splitParent;
    splitParent = splitParent.parentElement || splitParent.parentNode;
  }
  if (!splitParent) return null;

  const siblings = Array.from(splitParent.children || []).filter(
    (child) => child !== captionBranch,
  );
  const contentSiblings = siblings.filter((child) => {
    const hasChildren = (child.children || []).length > 0;
    const hasText = String(child.textContent || '').trim().length > 0;
    return hasChildren || hasText;
  });
  if (contentSiblings.length !== 1) return null;

  const unwrapEls = [splitParent];
  let cur = splitParent;
  while (cur && cur !== bodyEl) {
    const parent = cur.parentElement || cur.parentNode;
    if (!parent || (parent.children || []).length !== 1) return null;
    unwrapEls.push(parent);
    cur = parent;
  }

  return {
    unwrapEls,
    captionEl: captionBranch,
    mediaEl: contentSiblings[0],
  };
}

/**
 * Finds the common feed list parent containing `firstPost` and `allPosts`.
 * @param {Element} firstPost
 * @param {Element[]} allPosts
 * @returns {{ parent: Element, before: Element } | null}
 */
function findFeedMountPoint(firstPost, allPosts) {
  if (!firstPost || !firstPost.parentElement) return null;

  if (allPosts.length >= 2) {
    const secondPost = allPosts[1];
    let current = firstPost;
    while (
      current &&
      current.parentElement &&
      current.parentElement !== document.body
    ) {
      if (current.parentElement.contains(secondPost)) {
        return { parent: current.parentElement, before: current };
      }
      current = current.parentElement;
    }
  }

  return { parent: firstPost.parentElement, before: firstPost };
}

/**
 * Locates Facebook's static left "Feeds" navigation sidebar on the Friends feed.
 * @returns {Element | null}
 */
function findFeedsSidebar() {
  const feedsMain = findFeedsRoot();
  if (
    feedsMain &&
    feedsMain.previousElementSibling &&
    feedsMain.previousElementSibling.getAttribute('role') === 'navigation'
  ) {
    return feedsMain.previousElementSibling;
  }

  const navs = document.querySelectorAll('[role="navigation"]');
  for (let i = 0; i < navs.length; i += 1) {
    const label = navs[i].getAttribute('aria-label') || '';
    if (!label) return navs[i];
  }
  return null;
}

/**
 * Collapses or restores the left Feeds navigation sidebar.
 * @param {boolean} hide
 * @param {boolean} singlePostMode
 */
function syncFeedsSidebar(hide, singlePostMode) {
  document.documentElement.classList.toggle(
    SIDEBAR_OPEN_BODY_CLASS,
    Boolean(singlePostMode && !hide),
  );
  if (!hide) {
    const hidden = document.querySelectorAll(
      `[${LAYOUT_RULES.SIDEBAR_HIDDEN_ATTR}]`,
    );
    for (let i = 0; i < hidden.length; i += 1) {
      removeAttrIfPresent(hidden[i], LAYOUT_RULES.SIDEBAR_HIDDEN_ATTR);
    }
    return;
  }

  const sidebar = findFeedsSidebar();
  if (sidebar) {
    setAttrIfChanged(sidebar, LAYOUT_RULES.SIDEBAR_HIDDEN_ATTR, 'true');
  }
}

/**
 * Hides or restores Facebook's feed-tail loading skeletons and infinite-scroll
 * sentinels strictly inside the Feeds main container so chat windows and other
 * Facebook UI are never affected.
 * @param {boolean} hide
 * @param {boolean} singlePostMode
 * @param {Element[]} [posts]
 */
function syncLoadingPlaceholders(hide, singlePostMode, posts) {
  document.documentElement.classList.toggle(
    LOADING_MORE_BODY_CLASS,
    Boolean(singlePostMode && !hide),
  );

  if (!hide) {
    const hidden = document.querySelectorAll(
      `[${LAYOUT_RULES.LOADING_HIDDEN_ATTR}]`,
    );
    for (let i = 0; i < hidden.length; i += 1) {
      removeAttrIfPresent(hidden[i], LAYOUT_RULES.LOADING_HIDDEN_ATTR);
    }
    return;
  }

  const feedsRoot = findFeedsRoot();
  if (feedsRoot) {
    const nodes = feedsRoot.querySelectorAll(LAYOUT_RULES.LOADING_STATE_SELECTOR);
    for (let i = 0; i < nodes.length; i += 1) {
      if (posts && posts.some((post) => post.contains(nodes[i]))) continue;
      if (nodes[i].closest('[data-focus="feed_story"], [aria-posinset]')) continue;
      const target = nodes[i].closest('[role="article"]') || nodes[i];
      setAttrIfChanged(target, LAYOUT_RULES.LOADING_HIDDEN_ATTR, 'true');
    }
  }

  if (posts && posts.length >= 2) {
    const mount = findFeedMountPoint(posts[0], posts);
    if (mount && (!feedsRoot || feedsRoot.contains(mount.parent))) {
      const lastPost = posts[posts.length - 1];
      let lastRow = lastPost;
      while (
        lastRow &&
        lastRow.parentElement &&
        lastRow.parentElement !== mount.parent
      ) {
        lastRow = lastRow.parentElement;
      }
      let sibling = lastRow && lastRow.nextElementSibling;
      while (sibling) {
        setAttrIfChanged(sibling, LAYOUT_RULES.LOADING_HIDDEN_ATTR, 'true');
        sibling = sibling.nextElementSibling;
      }
    }
  }
}

/**
 * Tags the active post's card sections and feed-column ancestors for CSS Grid
 * full-bleed layout on landscape screens. Clears tags when passed null.
 * @param {Element | null} postEl
 */
function syncWideLayout(postEl) {
  if (!postEl) {
    const attrs = [
      LAYOUT_RULES.WIDE_ANCESTOR_ATTR,
      LAYOUT_RULES.WIDE_CARD_ATTR,
      LAYOUT_RULES.WIDE_SLOT_ATTR,
      LAYOUT_RULES.TEXT_SCALE_ATTR,
    ];
    for (let i = 0; i < attrs.length; i += 1) {
      const tagged = document.querySelectorAll(`[${attrs[i]}]`);
      for (let j = 0; j < tagged.length; j += 1) {
        removeAttrIfPresent(tagged[j], attrs[i]);
      }
    }
    return;
  }

  const feedsRoot = findFeedsRoot();
  const wantedAncestors = new Set();
  let ancestor = postEl.parentElement;
  while (ancestor && ancestor !== document.body && ancestor !== feedsRoot) {
    if (ancestor.getAttribute('role') !== 'main') {
      wantedAncestors.add(ancestor);
      setAttrIfChanged(ancestor, LAYOUT_RULES.WIDE_ANCESTOR_ATTR, 'true');
    }
    ancestor = ancestor.parentElement;
  }
  const existingAncestors = document.querySelectorAll(
    `[${LAYOUT_RULES.WIDE_ANCESTOR_ATTR}]`,
  );
  for (let i = 0; i < existingAncestors.length; i += 1) {
    if (!wantedAncestors.has(existingAncestors[i])) {
      removeAttrIfPresent(existingAncestors[i], LAYOUT_RULES.WIDE_ANCESTOR_ATTR);
    }
  }

  const sections = findCardSections(postEl);
  if (!sections) return;

  setAttrIfChanged(sections.container, LAYOUT_RULES.WIDE_CARD_ATTR, 'true');
  setAttrIfChanged(sections.headerEl, LAYOUT_RULES.WIDE_SLOT_ATTR, 'header');
  setAttrIfChanged(sections.footerEl, LAYOUT_RULES.WIDE_SLOT_ATTR, 'footer');

  const split = findBodySplit(sections.bodyEl);
  if (split) {
    removeAttrIfPresent(sections.bodyEl, LAYOUT_RULES.TEXT_SCALE_ATTR);
    for (let i = 0; i < split.unwrapEls.length; i += 1) {
      setAttrIfChanged(
        split.unwrapEls[i],
        LAYOUT_RULES.WIDE_SLOT_ATTR,
        'body-unwrap',
      );
    }
    setAttrIfChanged(split.captionEl, LAYOUT_RULES.WIDE_SLOT_ATTR, 'caption');
    setAttrIfChanged(split.mediaEl, LAYOUT_RULES.WIDE_SLOT_ATTR, 'media');
  } else {
    setAttrIfChanged(sections.bodyEl, LAYOUT_RULES.WIDE_SLOT_ATTR, 'body');
    const textScale = classifyTextScale(sections.bodyEl);
    if (textScale) {
      setAttrIfChanged(sections.bodyEl, LAYOUT_RULES.TEXT_SCALE_ATTR, textScale);
    } else {
      removeAttrIfPresent(sections.bodyEl, LAYOUT_RULES.TEXT_SCALE_ATTR);
    }
  }
}

const CARD_LAYOUT = {
  LOADING_MORE_BODY_CLASS,
  SIDEBAR_OPEN_BODY_CLASS,
  setAttrIfChanged,
  removeAttrIfPresent,
  discoverFeedPosts,
  classifyTextScale,
  findCardSections,
  findBodySplit,
  findFeedMountPoint,
  findFeedsSidebar,
  syncFeedsSidebar,
  syncLoadingPlaceholders,
  syncWideLayout,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CARD_LAYOUT;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { CARD_LAYOUT });
}
