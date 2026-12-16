'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isVirtualizedPost,
  canonicalizePermalink,
  extractPostId,
  isSeenInMap,
  markSeenInMap,
  unmarkSeenInMap,
} = require('../src/post-id');

function makeEl(tag, attrs = {}, children = []) {
  const normalizedChildren = children.map((child) =>
    typeof child === 'string'
      ? { nodeType: 3, nodeValue: child, textContent: child }
      : child,
  );

  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    attrs,
    childNodes: normalizedChildren,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name)
        ? attrs[name]
        : null;
    },
    get textContent() {
      return normalizedChildren.map((c) => c.textContent || c.nodeValue || '').join('');
    },
    querySelectorAll(selectorList) {
      const selectors = selectorList.split(',').map((s) => s.trim());
      const matches = [];

      function matchesSingle(candidate, sel) {
        if (sel === '[data-virtualized="true"]') {
          return candidate.getAttribute('data-virtualized') === 'true';
        }
        if (sel === 'a[href]') {
          return candidate.tagName === 'A' && candidate.getAttribute('href') !== null;
        }
        if (sel === 'span[dir="auto"]') {
          return (
            candidate.tagName === 'SPAN' &&
            candidate.getAttribute('dir') === 'auto'
          );
        }
        if (sel === 'img') return candidate.tagName === 'IMG';
        if (sel === 'video') return candidate.tagName === 'VIDEO';
        return false;
      }

      function walk(current) {
        for (const child of current.childNodes || []) {
          if (child.nodeType !== 1) continue;
          if (selectors.some((sel) => matchesSingle(child, sel))) {
            matches.push(child);
          }
          walk(child);
        }
      }

      walk(node);
      return matches;
    },
    querySelector(selectorList) {
      return node.querySelectorAll(selectorList)[0] || null;
    },
  };

  return node;
}

test('isVirtualizedPost detects data-virtualized placeholders and empty containers', () => {
  const virtualized = makeEl('div', { 'data-focus': 'feed_story' }, [
    makeEl('div', { 'data-virtualized': 'true' }, []),
  ]);
  const empty = makeEl('div', { 'data-focus': 'feed_story' }, []);
  const hydrated = makeEl('div', { 'data-focus': 'feed_story' }, [
    makeEl('span', { dir: 'auto' }, ['Hello friends']),
  ]);

  assert.equal(isVirtualizedPost(virtualized), true);
  assert.equal(isVirtualizedPost(empty), true);
  assert.equal(isVirtualizedPost(hydrated), false);
});

test('canonicalizePermalink strips tracking params and normalizes Facebook post URLs', () => {
  assert.equal(
    canonicalizePermalink(
      'https://www.facebook.com/manuel.perry1/posts/pfbid03476?__cft__[0]=abc&__tn__=xyz',
    ),
    'post:manuel.perry1/pfbid03476',
  );
  assert.equal(
    canonicalizePermalink(
      'https://www.facebook.com/groups/mygroup/permalink/123456/?ref=share',
    ),
    'group:mygroup/123456',
  );
  assert.equal(
    canonicalizePermalink(
      'https://www.facebook.com/events/1147173287745529/?acontext=foo',
    ),
    'event:1147173287745529',
  );
  assert.equal(
    canonicalizePermalink('https://www.facebook.com/photo/?fbid=98765&set=a.1'),
    'photo:98765',
  );
  assert.equal(
    canonicalizePermalink('https://www.facebook.com/story.php?story_fbid=111&id=222'),
    'story:222:111',
  );
  assert.equal(
    canonicalizePermalink('https://www.facebook.com/friend.profile'),
    null,
  );
});

test('extractPostId prefers permalink and falls back to stable author+text fingerprint', () => {
  const withPermalink = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex/posts/pfbid999?__tn__=R' }, ['2h']),
    makeEl('span', { dir: 'auto' }, ['Great hike today']),
  ]);
  assert.equal(extractPostId(withPermalink), 'post:alex/pfbid999');

  const withoutPermalinkA = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera?__tn__=C' }, ['Alex Rivera']),
    makeEl('span', { dir: 'auto' }, ['5m']),
    makeEl('span', { dir: 'auto' }, ['Great hike today in Yosemite']),
  ]);
  const withoutPermalinkB = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera?__tn__=DIFF' }, ['Alex Rivera']),
    makeEl('span', { dir: 'auto' }, ['2h']),
    makeEl('span', { dir: 'auto' }, ['Great hike today in Yosemite']),
  ]);

  const idA = extractPostId(withoutPermalinkA);
  const idB = extractPostId(withoutPermalinkB);
  assert.ok(idA && idA.startsWith('fp:alex.rivera:'));
  assert.equal(idA, idB);
});

test('extractPostId returns null for virtualized placeholders', () => {
  const placeholder = makeEl('div', {}, [
    makeEl('div', { 'data-virtualized': 'true' }, []),
  ]);
  assert.equal(extractPostId(placeholder), null);
});

test('markSeenInMap records entries and prunes oldest past maxEntries', () => {
  let map = {};
  map = markSeenInMap(map, 'p1', 100, 2);
  map = markSeenInMap(map, 'p2', 200, 2);
  assert.equal(isSeenInMap(map, 'p1'), true);
  assert.equal(isSeenInMap(map, 'p2'), true);

  map = markSeenInMap(map, 'p3', 300, 2);
  assert.equal(isSeenInMap(map, 'p1'), false);
  assert.equal(isSeenInMap(map, 'p2'), true);
  assert.equal(isSeenInMap(map, 'p3'), true);

  map = unmarkSeenInMap(map, 'p2');
  assert.equal(isSeenInMap(map, 'p2'), false);
  assert.equal(isSeenInMap(map, 'p3'), true);
});
