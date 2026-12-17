'use strict';

(() => {
  const { RULES, HELP_CONTENT } = globalThis.FBFO;

  const MESSAGE_GET_STATUS = 'GET_STATUS';

  const FEED_LABELS = {
    all: 'All',
    favorites: 'Favorites',
    friends: 'Friends',
    groups: 'Groups',
    pages: 'Pages',
  };

  const versionBadge = document.getElementById('version-badge');
  const statusText = document.getElementById('status-text');
  const toggleActive = document.getElementById('toggle-active');
  const toggleHideSeen = document.getElementById('toggle-hide-seen');
  const toggleFeedBtn = document.getElementById('toggle-feed-btn');
  const feedValueEl = document.getElementById('feed-value');
  const feedPanel = document.getElementById('feed-panel');
  const feedOptionBtns = Array.from(document.querySelectorAll('.feed-option'));
  const toggleHelpBtn = document.getElementById('toggle-help-btn');
  const helpPanel = document.getElementById('help-panel');

  function syncFeedSelection(filter) {
    const normalized = FEED_LABELS[filter] ? filter : RULES.DEFAULT_FEED_FILTER;
    if (feedValueEl) {
      feedValueEl.textContent = FEED_LABELS[normalized];
    }
    for (let i = 0; i < feedOptionBtns.length; i += 1) {
      const btn = feedOptionBtns[i];
      btn.setAttribute(
        'aria-checked',
        String(btn.getAttribute('data-feed') === normalized),
      );
    }
  }

  if (
    versionBadge &&
    chrome.runtime &&
    typeof chrome.runtime.getManifest === 'function'
  ) {
    versionBadge.textContent = `v${chrome.runtime.getManifest().version}`;
  }

  /**
   * Formats the status line for the active tab.
   * @param {{ enabled: boolean, isFriendsFeed: boolean, paused?: boolean, seenCount: number } | null} status
   * @returns {string}
   */
  function formatStatus(status) {
    if (!status) return 'Open Facebook to start reading';
    if (!status.enabled) {
      return 'Off · using regular Facebook';
    }
    if (status.paused) {
      return 'Paused · click the owl button to open';
    }
    if (!status.isFriendsFeed) return 'Click the owl button on Facebook to open Folio';

    const noun = status.seenCount === 1 ? 'post' : 'posts';
    return `Active · ${status.seenCount} seen ${noun}`;
  }

  /**
   * Queries the active tab's content script for live status.
   */
  function refreshStatus() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (!activeTab || typeof activeTab.id !== 'number') {
        statusText.textContent = formatStatus(null);
        return;
      }

      chrome.tabs.sendMessage(
        activeTab.id,
        { type: MESSAGE_GET_STATUS },
        (response) => {
          if (chrome.runtime.lastError || !response) {
            statusText.textContent = formatStatus(null);
            return;
          }
          statusText.textContent = formatStatus(response);
        },
      );
    });
  }

  chrome.storage.sync.get(RULES.DEFAULT_SETTINGS, (stored) => {
    const settings = { ...RULES.DEFAULT_SETTINGS, ...stored };
    toggleActive.checked = Boolean(settings[RULES.STORAGE_KEYS.ENABLED]);
    toggleHideSeen.checked = Boolean(
      settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS],
    );
    syncFeedSelection(settings[RULES.STORAGE_KEYS.FEED_FILTER]);
    refreshStatus();
  });

  if (toggleFeedBtn && feedPanel) {
    toggleFeedBtn.addEventListener('click', () => {
      const nextOpen = feedPanel.hidden;
      feedPanel.hidden = !nextOpen;
      toggleFeedBtn.setAttribute('aria-expanded', String(nextOpen));
    });
  }

  for (let i = 0; i < feedOptionBtns.length; i += 1) {
    const btn = feedOptionBtns[i];
    btn.addEventListener('click', () => {
      const nextFeed = btn.getAttribute('data-feed');
      if (!nextFeed || !FEED_LABELS[nextFeed]) return;
      syncFeedSelection(nextFeed);
      if (feedPanel && toggleFeedBtn) {
        feedPanel.hidden = true;
        toggleFeedBtn.setAttribute('aria-expanded', 'false');
      }
      chrome.storage.sync.set(
        { [RULES.STORAGE_KEYS.FEED_FILTER]: nextFeed },
        () => window.close(),
      );
    });
  }

  if (toggleHelpBtn && helpPanel) {
    if (HELP_CONTENT) {
      helpPanel.innerHTML = [
        `<p class="help-intro">${HELP_CONTENT.tagline}</p>`,
        HELP_CONTENT.renderBulletsHtml('help-list'),
        HELP_CONTENT.renderShortcutsHtml({ gridClass: 'help-keys', compact: true }),
      ].join('');
    }
    toggleHelpBtn.addEventListener('click', () => {
      const nextOpen = helpPanel.hidden;
      helpPanel.hidden = !nextOpen;
      toggleHelpBtn.setAttribute('aria-expanded', String(nextOpen));
    });
  }

  toggleActive.addEventListener('change', () => {
    chrome.storage.sync.set(
      {
        [RULES.STORAGE_KEYS.ENABLED]: toggleActive.checked,
        [RULES.STORAGE_KEYS.REDIRECT_TO_FRIENDS]: toggleActive.checked,
        [RULES.STORAGE_KEYS.SINGLE_POST_MODE]: toggleActive.checked,
      },
      refreshStatus,
    );
  });

  toggleHideSeen.addEventListener('change', () => {
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]: toggleHideSeen.checked },
      refreshStatus,
    );
  });
})();
