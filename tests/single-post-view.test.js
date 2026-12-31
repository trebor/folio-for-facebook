'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveHotkeyAction,
  resolveEndCardState,
  isEditableTarget,
  findNextEligibleIndex,
  findPrevEligibleIndex,
  findNearestEligibleIndex,
  findIncomingPostIndex,
  countUnreadEligible,
  findSavedPostIndex,
  findCardSections,
  findBodySplit,
  createSinglePostController,
} = require('../src/single-post-view');

function node(tag, attrs = {}, parentNode = null) {
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    isContentEditable: attrs.isContentEditable || false,
    parentNode,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name)
        ? attrs[name]
        : null;
    },
  };
}

test('isEditableTarget returns true for inputs, textareas, contenteditable, and ARIA textboxes', () => {
  assert.equal(isEditableTarget(node('input')), true);
  assert.equal(isEditableTarget(node('textarea')), true);
  assert.equal(isEditableTarget(node('select')), true);

  const commentBox = node('div', { role: 'textbox', contenteditable: 'true' });
  const nestedSpan = node('span', {}, commentBox);
  assert.equal(isEditableTarget(nestedSpan), true);

  const normalDiv = node('div', {}, node('body'));
  assert.equal(isEditableTarget(normalDiv), false);
});

test('findNextEligibleIndex skips ineligible entries and returns -1 at end', () => {
  const items = [
    { eligible: true },
    { eligible: false },
    { eligible: false },
    { eligible: true },
    { eligible: false },
  ];

  assert.equal(findNextEligibleIndex(items, 0), 3);
  assert.equal(findNextEligibleIndex(items, 3), -1);
  assert.equal(findNextEligibleIndex(items, -1), 0);
});

test('findPrevEligibleIndex walks backward skipping ineligible entries', () => {
  const items = [
    { eligible: false },
    { eligible: true },
    { eligible: false },
    { eligible: true },
  ];

  assert.equal(findPrevEligibleIndex(items, 3), 1);
  assert.equal(findPrevEligibleIndex(items, 1), -1);
});

test('findNearestEligibleIndex prefers forward from preferredIndex, then falls back backward', () => {
  const items = [
    { eligible: true },
    { eligible: false },
    { eligible: false },
  ];

  assert.equal(findNearestEligibleIndex(items, 1), 0);
  assert.equal(findNearestEligibleIndex(items, 0), 0);

  const allIneligible = [{ eligible: false }, { eligible: false }];
  assert.equal(findNearestEligibleIndex(allIneligible, 0), -1);
});

test('findCardSections locates header, body, and footer siblings while ignoring pre-header helper div', () => {
  function domNode(tag, attrs = {}, children = []) {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs,
      children,
      parentElement: null,
      parentNode: null,
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name)
          ? attrs[name]
          : null;
      },
      querySelector(selectorList) {
        const selectors = selectorList.split(',').map((s) => s.trim());
        function walk(cur) {
          for (const child of cur.children || []) {
            for (const sel of selectors) {
              const m = sel.match(/^\[([^=]+)="([^"]+)"\]$/);
              if (m && child.getAttribute(m[1]) === m[2]) return child;
            }
            const nested = walk(child);
            if (nested) return nested;
          }
          return null;
        }
        return walk(el);
      },
    };
    for (const child of children) {
      child.parentElement = el;
      child.parentNode = el;
    }
    return el;
  }

  const helper = domNode('div', { 'aria-hidden': 'true' });
  const header = domNode('div', {}, [
    domNode('span', { 'data-ad-rendering-role': 'profile_name' }),
  ]);
  const body = domNode('div', {}, [
    domNode('div', { 'data-ad-rendering-role': 'story_message' }),
  ]);
  const footer = domNode('div', {}, [
    domNode('div', { 'data-ad-rendering-role': 'like_button' }),
  ]);
  const card = domNode('div', {}, [helper, header, body, footer]);
  const story = domNode('div', { 'data-focus': 'feed_story' }, [card]);

  const sections = findCardSections(story);
  assert.ok(sections);
  assert.equal(sections.container, card);
  assert.equal(sections.headerEl, header);
  assert.equal(sections.bodyEl, body);
  assert.equal(sections.footerEl, footer);
});

test('findBodySplit separates story_message caption from media sibling and returns null for text-only posts', () => {
  function domNode(tag, attrs = {}, children = [], textContent = '') {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs,
      children,
      textContent,
      parentElement: null,
      parentNode: null,
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name)
          ? attrs[name]
          : null;
      },
      querySelector(selectorList) {
        const selectors = selectorList.split(',').map((s) => s.trim());
        function walk(cur) {
          for (const child of cur.children || []) {
            for (const sel of selectors) {
              const m = sel.match(/^\[([^=]+)="([^"]+)"\]$/);
              if (m && child.getAttribute(m[1]) === m[2]) return child;
            }
            const nested = walk(child);
            if (nested) return nested;
          }
          return null;
        }
        return walk(el);
      },
    };
    for (const child of children) {
      child.parentElement = el;
      child.parentNode = el;
    }
    return el;
  }

  const captionBranch = domNode('div', {}, [
    domNode('div', { 'data-ad-rendering-role': 'story_message' }, [], 'Great sunset!'),
  ]);
  const mediaBranch = domNode('div', {}, [domNode('img', { src: 'sunset.jpg' })]);
  const splitParent = domNode('div', {}, [captionBranch, mediaBranch]);
  const outerWrap = domNode('div', {}, [splitParent]);
  const body = domNode('div', {}, [outerWrap]);

  const split = findBodySplit(body);
  assert.ok(split);
  assert.equal(split.captionEl, captionBranch);
  assert.equal(split.mediaEl, mediaBranch);
  assert.deepEqual(split.unwrapEls, [splitParent, outerWrap, body]);

  const textOnlyBody = domNode('div', {}, [
    domNode('div', { 'data-ad-rendering-role': 'story_message' }, [], 'Just text'),
  ]);
  assert.equal(findBodySplit(textOnlyBody), null);
});

test('resolveHotkeyAction maps conflict-free keys and respects singlePostMode and modifiers', () => {
  assert.equal(resolveHotkeyAction({ key: 'ArrowRight' }, true), 'next');
  assert.equal(resolveHotkeyAction({ key: ' ', code: 'Space' }, true), 'next');
  assert.equal(resolveHotkeyAction({ key: 'ArrowLeft' }, true), 'prev');
  assert.equal(resolveHotkeyAction({ key: 'u' }, true), 'keep-unseen');
  assert.equal(resolveHotkeyAction({ key: 'h' }, true), 'toggle-hide-seen');
  assert.equal(resolveHotkeyAction({ key: 'f' }, true), 'toggle-mode');

  assert.equal(resolveHotkeyAction({ key: 'f' }, false), 'toggle-mode');
  assert.equal(resolveHotkeyAction({ key: 'ArrowRight' }, false), null);
  assert.equal(resolveHotkeyAction({ key: 'u' }, false), null);
  assert.equal(resolveHotkeyAction({ key: 'f', metaKey: true }, true), null);
  assert.equal(resolveHotkeyAction({ key: 'h', ctrlKey: true }, true), null);
});

test('discoverFeedPosts finds post rows via like_button LCA when Facebook omits data-focus and role=article', () => {
  const { discoverFeedPosts } = require('../src/card-layout');

  function domNode(tag, attrs = {}, children = []) {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs,
      children,
      parentElement: null,
      parentNode: null,
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name)
          ? attrs[name]
          : null;
      },
      querySelectorAll(selector) {
        const matches = [];
        const m = selector.match(/^\[([^=^]+)(\^?)=["']([^"']+)["']\]$/);
        function walk(cur) {
          for (const child of cur.children || []) {
            if (m) {
              const val = child.getAttribute(m[1]);
              if (val !== null && (m[2] === '^' ? val.startsWith(m[3]) : val === m[3])) {
                matches.push(child);
              }
            }
            walk(child);
          }
        }
        walk(el);
        return matches;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] || null;
      },
    };
    for (const child of children) {
      child.parentElement = el;
      child.parentNode = el;
    }
    return el;
  }

  const row1 = domNode('div', {}, [
    domNode('div', {}, [domNode('div', { 'data-ad-rendering-role': 'like_button' })]),
  ]);
  const row2 = domNode('div', {}, [
    domNode('div', {}, [domNode('div', { 'data-ad-rendering-role': 'like_button' })]),
  ]);
  const row3 = domNode('div', {}, [
    domNode('div', { 'data-virtualized': 'true' }),
  ]);
  const sentinel = domNode('div', {}, [
    domNode('div', { 'data-visualcompletion': 'loading-state' }),
  ]);
  const feedList = domNode('div', {}, [row1, row2, row3, sentinel]);
  const root = domNode('div', { role: 'main' }, [feedList]);

  const discovered = discoverFeedPosts(root, [
    '[data-focus="feed_story"]',
    '[aria-posinset]',
  ]);
  assert.deepEqual(discovered, [row1, row2, row3]);
});

test('classifyTextScale assigns short, medium, long tiers for text-only posts and null when media exists', () => {
  const { classifyTextScale } = require('../src/card-layout');

  function makeBody(text, withImg = false) {
    return {
      querySelector(sel) {
        if (sel.includes('story_message')) {
          return { textContent: text };
        }
        if (sel.includes('img')) {
          return withImg ? { tagName: 'IMG' } : null;
        }
        return null;
      },
    };
  }

  assert.equal(classifyTextScale(makeBody('Short update today!')), 'short');
  assert.equal(classifyTextScale(makeBody('a'.repeat(250))), 'medium');
  assert.equal(classifyTextScale(makeBody('a'.repeat(600))), 'long');
  assert.equal(classifyTextScale(makeBody('With photo', true)), null);
});

test('resolveEndCardState covers loading, arrival, reading, checking for more, and caught up states', () => {
  const base = {
    entriesCount: 0,
    activeIdx: -1,
    atEndCard: false,
    isBootLoading: false,
    isInitialChecking: false,
    isUnloadedPost: false,
    pendingAdvance: false,
    loadMoreTimedOut: false,
    checkedCount: 0,
    seenCount: 0,
  };

  const boot = resolveEndCardState({ ...base, isBootLoading: true });
  assert.equal(boot.show, true);
  assert.equal(boot.checking, true);
  assert.equal(boot.title, 'Loading\u2026');
  assert.equal(boot.subtitle, '');

  const checking = resolveEndCardState({
    ...base,
    entriesCount: 4,
    isInitialChecking: true,
    seenCount: 10,
  });
  assert.equal(checking.show, true);
  assert.equal(checking.checking, true);
  assert.equal(checking.title, 'Loading\u2026');

  const reading = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 0,
  });
  assert.equal(reading.show, false);

  const loadingPost = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 2,
    postNumber: 3,
    isLoadingPost: true,
  });
  assert.equal(loadingPost.show, true);
  assert.equal(loadingPost.loading, true);
  assert.equal(loadingPost.title, 'Loading post #3\u2026');

  const unloaded = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 2,
    postNumber: 3,
    postUrl: 'https://www.facebook.com/alex/posts/12345',
    isUnloadedPost: true,
  });
  assert.equal(unloaded.show, true);
  assert.equal(unloaded.unloadedPost, true);
  assert.equal(unloaded.title, 'Post #3 didn\u2019t load');
  assert.equal(unloaded.postUrl, 'https://www.facebook.com/alex/posts/12345');
  assert.match(unloaded.subtitle, /Facebook/);

  const checkingMore = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 3,
    atEndCard: true,
    pendingAdvance: true,
    seenCount: 10,
  });
  assert.equal(checkingMore.show, true);
  assert.equal(checkingMore.loading, true);
  assert.equal(checkingMore.title, 'Checking for more posts\u2026');
  assert.equal(checkingMore.subtitle, '');

  const timedOut = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 3,
    atEndCard: true,
    loadMoreTimedOut: true,
    emptyCheckStreak: 1,
    checkedCount: 4,
    seenCount: 10,
  });
  assert.equal(timedOut.title, 'No more posts');
  assert.match(timedOut.subtitle, /nothing else for you/i);

  const skinner = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 3,
    atEndCard: true,
    loadMoreTimedOut: true,
    emptyCheckStreak: 3,
    checkedCount: 4,
    seenCount: 10,
  });
  assert.match(skinner.subtitle, /Skinner/i);

  const clamped = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 3,
    atEndCard: true,
    loadMoreTimedOut: true,
    emptyCheckStreak: 99,
    checkedCount: 4,
    seenCount: 10,
  });
  assert.match(clamped.subtitle, /out of jokes/i);

  const caughtUpAfterVisit = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: 3,
    atEndCard: true,
    checkedCount: 4,
    seenCount: 10,
  });
  assert.equal(caughtUpAfterVisit.title, 'You\u2019re all caught up');
  assert.match(caughtUpAfterVisit.subtitle, /You read 4 posts/);
  assert.ok(caughtUpAfterVisit.hint.includes('\u2190'));

  const returningNothingNew = resolveEndCardState({
    ...base,
    entriesCount: 4,
    activeIdx: -1,
    seenCount: 10,
  });
  assert.equal(returningNothingNew.title, 'No new posts');
  assert.match(returningNothingNew.subtitle, /last visit/);
  assert.equal(returningNothingNew.hint, '');

  const firstTimeEmpty = resolveEndCardState({
    ...base,
    entriesCount: 0,
    activeIdx: -1,
    feedFilter: 'favorites',
    atEndCard: true,
    seenCount: 10,
  });
  assert.equal(firstTimeEmpty.feedLabel, 'Favorites feed');
  assert.equal(firstTimeEmpty.title, 'No posts right now');
  assert.match(firstTimeEmpty.subtitle, /favorites feed/i);
});

test('findSavedPostIndex restores matching eligible post across multi-ID candidates and ignores ineligible posts', () => {
  const entries = [
    { eligible: true, postIds: ['fp:alice:1111'] },
    { eligible: false, postIds: ['reel:999', 'fp:bob:2222'] },
    { eligible: true, postIds: ['photo:555', 'fp:carol:3333'] },
  ];

  assert.equal(findSavedPostIndex(entries, ['fp:carol:3333']), 2);
  assert.equal(findSavedPostIndex(entries, ['photo:555']), 2);
  assert.equal(findSavedPostIndex(entries, ['reel:999']), -1);
  assert.equal(findSavedPostIndex(entries, ['fp:missing:0000']), -1);
});

test('findIncomingPostIndex finds first eligible post not viewed this session after activeIdx', () => {
  const entries = [
    { eligible: true, viewedThisSession: true },
    { eligible: false, viewedThisSession: false },
    { eligible: true, viewedThisSession: true },
    { eligible: true, viewedThisSession: false },
  ];

  assert.equal(findIncomingPostIndex(entries, 0), 3);
  assert.equal(findIncomingPostIndex(entries, 3), -1);
  assert.equal(findIncomingPostIndex(entries, -1), 3);

  const noneLeft = [
    { eligible: true, viewedThisSession: true },
    { eligible: false, viewedThisSession: false },
  ];
  assert.equal(findIncomingPostIndex(noneLeft, -1), -1);
});

test('countUnreadEligible counts only eligible posts not yet seen or viewed this session', () => {
  const activeEl = { id: 'active' };
  const entries = [
    { el: activeEl, eligible: true, seen: false, viewedThisSession: false },
    { el: { id: '2' }, eligible: true, seen: true, viewedThisSession: true },
    { el: { id: '3' }, eligible: true, seen: false, viewedThisSession: true },
    { el: { id: '4' }, eligible: false, seen: true, viewedThisSession: false },
    { el: { id: '5' }, eligible: true, seen: false, viewedThisSession: false },
  ];

  assert.equal(countUnreadEligible(entries), 2);
  assert.equal(countUnreadEligible(entries, activeEl), 1);
  assert.equal(countUnreadEligible([]), 0);
});

function createFakeEl(tagName = 'div', attrs = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const classSet = new Set();
  const children = [];
  const subEls = new Map();

  function parseHtmlHooks(html) {
    subEls.clear();
    const re = /data-fbfo-([a-z-]+)="([^"]+)"/g;
    let m = re.exec(html);
    while (m) {
      const key = `[data-fbfo-${m[1]}="${m[2]}"]`;
      const bareKey = `[data-fbfo-${m[1]}]`;
      if (!subEls.has(key)) subEls.set(key, createFakeEl('span'));
      if (!subEls.has(bareKey)) subEls.set(bareKey, subEls.get(key));
      m = re.exec(html);
    }
    const clsRe = /class="[^"]*\b(fbfo-end-card)\b[^"]*"/;
    const clsMatch = clsRe.exec(html);
    if (clsMatch) subEls.set('.fbfo-end-card', createFakeEl('div'));
  }

  let innerHtml = '';
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    textContent: '',
    innerText: '',
    hidden: false,
    disabled: false,
    isConnected: false,
    parentNode: null,
    parentElement: null,
    children,
    classList: {
      add(c) {
        classSet.add(c);
      },
      remove(c) {
        classSet.delete(c);
      },
      toggle(c, force) {
        const on = force === undefined ? !classSet.has(c) : Boolean(force);
        if (on) classSet.add(c);
        else classSet.delete(c);
        return on;
      },
      contains(c) {
        return classSet.has(c);
      },
    },
    get innerHTML() {
      return innerHtml;
    },
    set innerHTML(val) {
      innerHtml = String(val || '');
      parseHtmlHooks(innerHtml);
    },
    getAttribute(name) {
      return attrMap.has(name) ? attrMap.get(name) : null;
    },
    setAttribute(name, value) {
      attrMap.set(name, String(value));
    },
    hasAttribute(name) {
      return attrMap.has(name);
    },
    removeAttribute(name) {
      attrMap.delete(name);
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild(child) {
      child.parentNode = el;
      child.parentElement = el;
      child.isConnected = true;
      children.push(child);
      return child;
    },
    insertBefore(child) {
      return el.appendChild(child);
    },
    remove() {
      el.isConnected = false;
      const idx = el.parentNode ? el.parentNode.children.indexOf(el) : -1;
      if (idx !== -1) el.parentNode.children.splice(idx, 1);
      el.parentNode = null;
      el.parentElement = null;
    },
    closest() {
      return null;
    },
    contains(other) {
      return other === el;
    },
    getBoundingClientRect() {
      return { width: 400, height: 300 };
    },
    querySelector(sel) {
      if (subEls.has(sel)) return subEls.get(sel);
      if (sel === '[data-ad-rendering-role="story_message"]') return el._storyMsg || null;
      if (sel === '[data-ad-rendering-role="profile_name"]') return el._profile || null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'a[href]') return el._links || [];
      if (sel === '[data-ad-rendering-role="story_message"]') {
        return el._storyMsg ? [el._storyMsg] : [];
      }
      if (sel === 'img, video, iframe, canvas') return el._media || [];
      if (sel === '[data-ad-rendering-role], a[href], span[dir="auto"]') {
        return el._content || [];
      }
      return [];
    },
  };
  return el;
}

function makeFakePost(id) {
  const link = createFakeEl('a', { href: `https://www.facebook.com/alex/posts/${id}` });
  link.textContent = 'Post text content';
  link.getBoundingClientRect = () => ({ width: 200, height: 24 });
  const msg = createFakeEl('div', { 'data-ad-rendering-role': 'story_message' });
  msg.textContent = `Unique post body for ${id} so fingerprint stays distinct`;
  const post = createFakeEl('div', { 'data-focus': 'feed_story' });
  post.textContent = msg.textContent;
  post.innerText = msg.textContent;
  post._links = [link];
  post._storyMsg = msg;
  post._content = [link];
  return post;
}

function withControllerEnv(fn) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevEvent = globalThis.Event;

  let nextTimerId = 1;
  const timers = new Map();
  let scrollCount = 0;

  const docEl = createFakeEl('html');
  const body = createFakeEl('body');
  const storage = new Map();

  globalThis.Event = class FakeEvent {
    constructor(type) {
      this.type = type;
    }
  };
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    setTimeout(cb, ms) {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    scrollTo() {
      scrollCount += 1;
    },
    dispatchEvent() {},
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle() {
      return { display: 'block', visibility: 'visible', opacity: '1' };
    },
    requestAnimationFrame(cb) {
      cb();
    },
  };
  globalThis.document = {
    documentElement: docEl,
    body,
    createElement: (tag) => createFakeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  function flushTimers() {
    const entries = Array.from(timers.entries());
    timers.clear();
    for (const [, t] of entries) {
      t.cb();
    }
  }

  function findBar() {
    return body.children.find((c) => c.id === 'fbfo-pager-bar') || null;
  }

  function findEndCard() {
    return body.children.find((c) => c.id === 'fbfo-empty-notice') || null;
  }

  try {
    fn({
      flushTimers,
      findBar,
      findEndCard,
      getTimerCount: () => timers.size,
      getScrollCount: () => scrollCount,
    });
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.Event = prevEvent;
  }
}

test('goNext triggers check-for-more on the end card and ignores duplicate presses while checking', () => {
  withControllerEnv(({ flushTimers, findEndCard, getScrollCount }) => {
    const post1 = makeFakePost('101');
    let posts = [post1];
    const marked = [];

    const controller = createSinglePostController({
      getPosts: () => posts,
      onMarkSeen: (ids) => marked.push(...ids),
      onUnmarkSeen: () => {},
      onToggleSinglePost: () => {},
      onToggleHideSeen: () => {},
      onResetSeen: () => {},
      onCloseTab: () => {},
    });

    try {
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap: {} });
      assert.equal(marked.length, 0);

      // Depart post 1 -> auto check on end card
      controller.goNext();
      assert.ok(findEndCard());
      assert.equal(
        findEndCard().querySelector('[data-fbfo-end-title]').textContent,
        'Checking for more posts\u2026',
      );
      const scrollsWhileAutoChecking = getScrollCount();

      // Duplicate press while pendingAdvance is true is ignored
      controller.goNext();
      assert.equal(getScrollCount(), scrollsWhileAutoChecking);

      // Auto check times out -> caught up card
      flushTimers();
      assert.equal(
        findEndCard().querySelector('[data-fbfo-end-title]').textContent,
        'You\u2019re all caught up',
      );

      // Pressing Next on the end card manually triggers "Check for more posts"
      controller.goNext();
      assert.equal(
        findEndCard().querySelector('[data-fbfo-end-title]').textContent,
        'Checking for more posts\u2026',
      );

      // Manual check times out -> "No more posts"
      flushTimers();
      assert.equal(
        findEndCard().querySelector('[data-fbfo-end-title]').textContent,
        'No more posts',
      );
    } finally {
      controller.destroy();
    }
  });
});

test('controller marks a post seen only when departing it, not on render or blocked goPrev', () => {
  withControllerEnv(() => {
    const post1 = makeFakePost('201');
    const post2 = makeFakePost('202');
    const posts = [post1, post2];
    const marked = [];

    const controller = createSinglePostController({
      getPosts: () => posts,
      onMarkSeen: (ids) => marked.push(ids),
      onUnmarkSeen: () => {},
      onToggleSinglePost: () => {},
      onToggleHideSeen: () => {},
      onResetSeen: () => {},
      onCloseTab: () => {},
    });

    try {
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap: {} });
      assert.equal(marked.length, 0);

      // Pressing Prev on post #1 must not mark post #1 as seen
      controller.goPrev();
      assert.equal(marked.length, 0);

      // Departing post #1 marks only post #1 as seen
      controller.goNext();
      assert.equal(marked.length, 1);
      assert.equal(marked[0][0], 'post:alex/201');
      assert.equal(post2.getAttribute('data-fbfo-active-post'), 'true');
    } finally {
      controller.destroy();
    }
  });
});

test('newly arrived posts exit the end card automatically even after load-more timed out', () => {
  withControllerEnv(({ flushTimers, findEndCard }) => {
    const post1 = makeFakePost('301');
    let posts = [post1];
    let seenMap = {};

    const controller = createSinglePostController({
      getPosts: () => posts,
      onMarkSeen: (ids) => {
        for (const id of ids) seenMap = { ...seenMap, [id]: 1 };
      },
      onUnmarkSeen: () => {},
      onToggleSinglePost: () => {},
      onToggleHideSeen: () => {},
      onResetSeen: () => {},
      onCloseTab: () => {},
    });

    try {
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap });
      controller.goNext();
      flushTimers();
      assert.ok(findEndCard());

      const post2 = makeFakePost('302');
      posts = [post1, post2];
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap });

      assert.equal(findEndCard(), null);
      assert.equal(post2.getAttribute('data-fbfo-active-post'), 'true');
    } finally {
      controller.destroy();
    }
  });
});

test('counter sets data-fbfo-has-unread accurately while reading, reviewing, and caught up', () => {
  withControllerEnv(({ flushTimers, findBar }) => {
    const post1 = makeFakePost('401');
    const post2 = makeFakePost('402');
    let posts = [post1, post2];
    let seenMap = {};

    const controller = createSinglePostController({
      getPosts: () => posts,
      onMarkSeen: (ids) => {
        for (const id of ids) seenMap = { ...seenMap, [id]: 1 };
      },
      onUnmarkSeen: () => {},
      onToggleSinglePost: () => {},
      onToggleHideSeen: () => {},
      onResetSeen: () => {},
      onCloseTab: () => {},
    });

    try {
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap });
      const counter = findBar().querySelector('[data-fbfo-counter]');
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'true');
      assert.match(counter.getAttribute('data-fbfo-tooltip'), /1 more unread/);

      controller.goNext();
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'false');
      assert.equal(counter.getAttribute('data-fbfo-tooltip'), '2 of 2');

      // A 3rd post arrives while reading post 2 -> highlights again
      const post3 = makeFakePost('403');
      posts = [post1, post2, post3];
      controller.sync(posts, { singlePostMode: true, hideSeenPosts: true, seenMap });
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'true');
      assert.match(counter.getAttribute('data-fbfo-tooltip'), /1 more unread/);

      controller.goNext();
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'false');
      assert.equal(counter.getAttribute('data-fbfo-tooltip'), '3 of 3');

      controller.goNext();
      flushTimers();
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'false');

      // Step back to review already-read post -> still no unread posts
      controller.goPrev();
      assert.equal(counter.getAttribute('data-fbfo-has-unread'), 'false');
    } finally {
      controller.destroy();
    }
  });
});
