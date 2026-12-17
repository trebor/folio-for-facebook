'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getFeedFilterFromUrl,
  isFolioFeedUrl,
  isFriendsFeedUrl,
  isHomeFeedUrl,
  isPostOrMediaModalUrl,
  buildFeedUrl,
  buildFriendsFeedUrl,
} = require('../src/feed-url');

test('isFriendsFeedUrl matches Friends feed URLs on www and web hosts', () => {
  assert.equal(
    isFriendsFeedUrl('https://www.facebook.com/?filter=friends&sk=h_chr'),
    true,
  );
  assert.equal(
    isFriendsFeedUrl('https://web.facebook.com/?filter=friends'),
    true,
  );
});

test('isFriendsFeedUrl rejects Home feed, other filters, and profiles', () => {
  assert.equal(isFriendsFeedUrl('https://www.facebook.com/'), false);
  assert.equal(isFriendsFeedUrl('https://www.facebook.com/?filter=groups'), false);
  assert.equal(isFriendsFeedUrl('https://www.facebook.com/zuck'), false);
  assert.equal(isFriendsFeedUrl('https://example.com/?filter=friends'), false);
  assert.equal(isFriendsFeedUrl('not-a-url'), false);
});

test('isHomeFeedUrl matches bare Home feed and rejects explicit filters or permalinks', () => {
  assert.equal(isHomeFeedUrl('https://www.facebook.com/'), true);
  assert.equal(isHomeFeedUrl('https://www.facebook.com/home.php'), true);
  assert.equal(isHomeFeedUrl('https://www.facebook.com/?sk=h_nor'), true);

  assert.equal(
    isHomeFeedUrl('https://www.facebook.com/?filter=friends&sk=h_chr'),
    false,
  );
  assert.equal(isHomeFeedUrl('https://www.facebook.com/?filter=groups'), false);
  assert.equal(isHomeFeedUrl('https://www.facebook.com/?fbid=12345'), false);
  assert.equal(isHomeFeedUrl('https://www.facebook.com/groups/123'), false);
});

test('buildFriendsFeedUrl preserves Facebook host and falls back to www', () => {
  assert.equal(
    buildFriendsFeedUrl('https://web.facebook.com/'),
    'https://web.facebook.com/?filter=friends&sk=h_chr',
  );
  assert.equal(
    buildFriendsFeedUrl('https://example.com/'),
    'https://www.facebook.com/?filter=friends&sk=h_chr',
  );
  assert.equal(
    buildFriendsFeedUrl(),
    'https://www.facebook.com/?filter=friends&sk=h_chr',
  );
});

test('isPostOrMediaModalUrl matches post/photo/video modals and rejects profiles and settings', () => {
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/alex/posts/pfbid123'),
    true,
  );
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/photo/?fbid=12345'),
    true,
  );
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/reel/98765'),
    true,
  );
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/alex.rivera'),
    false,
  );
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/profile.php?id=12345'),
    false,
  );
  assert.equal(
    isPostOrMediaModalUrl('https://www.facebook.com/settings'),
    false,
  );
});

test('isFolioFeedUrl and buildFeedUrl support all five Facebook Feeds tabs with all as default', () => {
  for (const filter of ['all', 'favorites', 'friends', 'groups', 'pages']) {
    const url = buildFeedUrl('https://web.facebook.com/', filter);
    assert.equal(url, `https://web.facebook.com/?filter=${filter}&sk=h_chr`);
    assert.equal(isFolioFeedUrl(url), true);
    assert.equal(getFeedFilterFromUrl(url), filter);
  }
  assert.equal(
    buildFeedUrl('https://www.facebook.com/', 'invalid'),
    'https://www.facebook.com/?filter=all&sk=h_chr',
  );
  assert.equal(isFolioFeedUrl('https://www.facebook.com/'), false);
});
