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
  findSavedPostIndex,
  findCardSections,
  findBodySplit,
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
