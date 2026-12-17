'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isVirtualizedPost,
  canonicalizePermalink,
  extractPostIds,
  extractPostId,
  isSeenInMap,
  isAnySeenInMap,
  markSeenInMap,
  markManySeenInMap,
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
        if (sel === 'img[src]') {
          return candidate.tagName === 'IMG' && candidate.getAttribute('src') !== null;
        }
        if (sel === 'video[poster]') {
          return (
            candidate.tagName === 'VIDEO' &&
            candidate.getAttribute('poster') !== null
          );
        }
        if (sel === 'span[dir="auto"]') {
          return (
            candidate.tagName === 'SPAN' &&
            candidate.getAttribute('dir') === 'auto'
          );
        }
        const roleMatch = sel.match(/^\[data-ad-rendering-role="([^"]+)"\]$/);
        if (roleMatch) {
          return candidate.getAttribute('data-ad-rendering-role') === roleMatch[1];
        }
        if (sel === 'img') return candidate.tagName === 'IMG';
        if (sel === 'video') return candidate.tagName === 'VIDEO';
        if (sel === 'iframe') return candidate.tagName === 'IFRAME';
        if (sel === 'canvas') return candidate.tagName === 'CANVAS';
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

test('canonicalizePermalink keeps permanent numeric IDs and ignores ephemeral pfbid tokens', () => {
  assert.equal(
    canonicalizePermalink(
      'https://www.facebook.com/manuel.perry1/posts/pfbid03476?__cft__[0]=abc',
    ),
    null,
  );
  assert.equal(
    canonicalizePermalink(
      'https://www.facebook.com/manuel.perry1/posts/10234567890?__tn__=R',
    ),
    'post:manuel.perry1/10234567890',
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

test('extractPostId stays stable when pfbid, relative timestamps, comment counts, and CDN tokens change', () => {
  const visit1 = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera/posts/pfbid0AAA111' }, ['3 hours ago']),
    makeEl('span', { dir: 'auto' }, ['3 hours ago']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, ['Great hike today in Yosemite']),
    makeEl('img', { src: 'https://scontent-sjc3-1.xx.fbcdn.net/v/t39/474492858_10233774453172809_5386139278044927557_n.jpg?oh=TOKEN1' }),
    makeEl('span', { dir: 'auto' }, ['2 comments']),
  ]);

  const visit2 = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera/posts/pfbid0ZZZ999' }, ['16 hours ago']),
    makeEl('span', { dir: 'auto' }, ['Yesterday at 4:12 PM']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, ['Great hike today in Yosemite']),
    makeEl('img', { src: 'https://scontent-sjc6-1.xx.fbcdn.net/v/t39/474492858_10233774453172809_5386139278044927557_n.jpg?oh=TOKEN2' }),
    makeEl('span', { dir: 'auto' }, ['14 comments']),
  ]);

  const id1 = extractPostId(visit1);
  const id2 = extractPostId(visit2);
  assert.ok(id1 && id1.startsWith('fp:alex.rivera:'));
  assert.equal(id1, id2);
});

test('extractPostId stays stable across See more expansion and lazy image load timing', () => {
  const longText =
    'Question: Are there companies that upcycle laptops? There are artists and first-responders who could use decommissioned laptops from startups.';
  const truncated = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      `${longText.slice(0, 105)}... See more`,
    ]),
  ]);
  const expandedWithLazyImg = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [longText]),
    makeEl('img', {
      src: 'https://scontent.xx.fbcdn.net/v/t39/474492858_10233774453172809_n.jpg',
    }),
  ]);

  assert.equal(extractPostId(truncated), extractPostId(expandedWithLazyImg));
});

test('extractPostId returns null for virtualized placeholders and partial header-only posts', () => {
  const placeholder = makeEl('div', {}, [
    makeEl('div', { 'data-virtualized': 'true' }, []),
  ]);
  assert.equal(extractPostId(placeholder), null);

  const partialHeaderOnly = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    makeEl('span', { dir: 'auto' }, ['3 hours ago']),
  ]);
  assert.equal(extractPostId(partialHeaderOnly), null);

  const videoOnly = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    makeEl('video', {
      poster: 'https://scontent.xx.fbcdn.net/v/t15/1234567_8901234_n.jpg?oh=abc',
    }),
  ]);
  const videoId = extractPostId(videoOnly);
  assert.ok(videoId && videoId.startsWith('fp:alex.rivera:'));
});

test('markSeenInMap records entries, prunes oldest past maxEntries, and unmarkSeenInMap removes one', () => {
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

test('extractPostIds matches across reloads when a permalink appears lazily and ignores obfuscated description decoys', () => {
  const visit1NoPermalink = makeEl('div', {}, [
    makeEl('span', { 'data-ad-rendering-role': 'profile_name' }, [
      makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    ]),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      'Great hike today in Yosemite with the whole crew',
    ]),
    makeEl('span', { 'data-ad-rendering-role': 'description' }, [
      'gASLcfgw1WR4kZr6YEPhOA35VKVZAMtjHqRE2OWj1MAoJABhIgv7Vs8J4VoH',
    ]),
  ]);

  const visit2WithLazyPermalink = makeEl('div', {}, [
    makeEl('span', { 'data-ad-rendering-role': 'profile_name' }, [
      makeEl('a', { href: 'https://www.facebook.com/alex.rivera' }, ['Alex Rivera']),
    ]),
    makeEl('a', { href: 'https://www.facebook.com/photo/?fbid=987654321' }, ['Photo']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      'Great hike today in Yosemite with the whole crew',
    ]),
    makeEl('span', { 'data-ad-rendering-role': 'description' }, [
      'DIFFERENT_RANDOM_DECOY_TOKEN_9999999999999999999999999',
    ]),
  ]);

  const ids1 = extractPostIds(visit1NoPermalink);
  const ids2 = extractPostIds(visit2WithLazyPermalink);
  assert.ok(ids1.length >= 1);
  assert.ok(ids2.includes('photo:987654321'));

  const seenMap = markManySeenInMap({}, ids1, 1000, 100);
  assert.equal(isAnySeenInMap(seenMap, ids2), true);
});

test('extractPostIds normalizes /stories/ID and /groups/G/user/ID author links to profile:ID', () => {
  const withActiveStory = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/stories/1000123456/UzpfSVNDOg/' }, ['Avatar']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      'Beautiful morning walk down by the harbor today',
    ]),
  ]);

  const afterStoryExpires = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/profile.php?id=1000123456' }, ['Alex']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      'Beautiful morning walk down by the harbor today',
    ]),
  ]);

  const groupPost = makeEl('div', {}, [
    makeEl('a', { href: 'https://www.facebook.com/groups/999888/user/1000123456/' }, ['Alex']),
    makeEl('div', { 'data-ad-rendering-role': 'story_message' }, [
      'Beautiful morning walk down by the harbor today',
    ]),
  ]);

  const idStory = extractPostId(withActiveStory);
  const idProfile = extractPostId(afterStoryExpires);
  const idGroup = extractPostId(groupPost);

  assert.ok(idStory && idStory.startsWith('fp:profile:1000123456:'));
  assert.equal(idStory, idProfile);
  assert.equal(idGroup, idProfile);
});
