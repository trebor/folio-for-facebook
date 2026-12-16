'use strict';

(() => {
  const { RULES, FEED_URL } = globalThis.FBFO;

  const MESSAGE_GET_STATUS = 'GET_STATUS';

  const versionBadge = document.getElementById('version-badge');
  const statusText = document.getElementById('status-text');
  const toggleHelpBtn = document.getElementById('toggle-help-btn');
  const helpPanel = document.getElementById('help-panel');
  const controlsCard = document.getElementById('controls-card');
  const toggleEnabled = document.getElementById('toggle-enabled');
  const toggleRedirect = document.getElementById('toggle-redirect');
  const toggleSinglePost = document.getElementById('toggle-single-post');
  const toggleHideSeen = document.getElementById('toggle-hide-seen');
  const toggleHideSidebar = document.getElementById('toggle-hide-sidebar');
  const resetSeenBtn = document.getElementById('reset-seen-btn');
  const resetSeenLabel = document.getElementById('reset-seen-label');
  const openFriendsBtn = document.getElementById('open-friends-btn');

  if (versionBadge && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
    versionBadge.textContent = `v${chrome.runtime.getManifest().version}`;
  }

  /**
   * Formats the status line for the active tab.
   * @param {{ enabled: boolean, isFriendsFeed: boolean, seenCount: number } | null} status
   * @returns {string}
   */
  function formatStatus(status) {
    if (!status) return 'Open Facebook to start reading';
    if (!status.enabled) return 'Paused';
    if (!status.isFriendsFeed) return 'Open Friends feed to activate';

    const noun = status.seenCount === 1 ? 'post' : 'posts';
    return `Active · ${status.seenCount} seen ${noun}`;
  }

  /**
   * Updates the Reset seen posts button label and disabled state.
   * @param {number} count
   */
  function updateSeenButton(count) {
    resetSeenLabel.textContent =
      count > 0 ? `Reset seen posts (${count})` : 'Reset seen posts';
    resetSeenBtn.disabled = count === 0;
  }

  /**
   * Loads the current seen-post count from local extension storage.
   */
  function refreshSeenCount() {
    chrome.storage.local.get(
      { [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: {} },
      (stored) => {
        const seenMap = stored[RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS] || {};
        updateSeenButton(Object.keys(seenMap).length);
      },
    );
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

  /**
   * Syncs checkbox disabled state so dependent controls dim when paused.
   */
  function syncToggleStates() {
    const disabled = !toggleEnabled.checked;
    controlsCard.classList.toggle('is-disabled', disabled);
    toggleRedirect.disabled = disabled;
    toggleSinglePost.disabled = disabled;
    toggleHideSeen.disabled = disabled;
    toggleHideSidebar.disabled = disabled;
  }

  chrome.storage.sync.get(RULES.DEFAULT_SETTINGS, (stored) => {
    const settings = { ...RULES.DEFAULT_SETTINGS, ...stored };
    toggleEnabled.checked = Boolean(settings[RULES.STORAGE_KEYS.ENABLED]);
    toggleRedirect.checked = Boolean(
      settings[RULES.STORAGE_KEYS.REDIRECT_TO_FRIENDS],
    );
    toggleSinglePost.checked = Boolean(
      settings[RULES.STORAGE_KEYS.SINGLE_POST_MODE],
    );
    toggleHideSeen.checked = Boolean(
      settings[RULES.STORAGE_KEYS.HIDE_SEEN_POSTS],
    );
    toggleHideSidebar.checked = Boolean(
      settings[RULES.STORAGE_KEYS.HIDE_FEEDS_SIDEBAR],
    );
    syncToggleStates();
    refreshStatus();
    refreshSeenCount();
  });

  if (toggleHelpBtn && helpPanel) {
    toggleHelpBtn.addEventListener('click', () => {
      const nextOpen = helpPanel.hidden;
      helpPanel.hidden = !nextOpen;
      toggleHelpBtn.classList.toggle('is-active', nextOpen);
      toggleHelpBtn.setAttribute('aria-expanded', String(nextOpen));
    });
  }

  toggleEnabled.addEventListener('change', () => {
    syncToggleStates();
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.ENABLED]: toggleEnabled.checked },
      refreshStatus,
    );
  });

  toggleRedirect.addEventListener('change', () => {
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.REDIRECT_TO_FRIENDS]: toggleRedirect.checked },
      refreshStatus,
    );
  });

  toggleSinglePost.addEventListener('change', () => {
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.SINGLE_POST_MODE]: toggleSinglePost.checked },
      refreshStatus,
    );
  });

  toggleHideSeen.addEventListener('change', () => {
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.HIDE_SEEN_POSTS]: toggleHideSeen.checked },
      refreshStatus,
    );
  });

  toggleHideSidebar.addEventListener('change', () => {
    chrome.storage.sync.set(
      { [RULES.STORAGE_KEYS.HIDE_FEEDS_SIDEBAR]: toggleHideSidebar.checked },
      refreshStatus,
    );
  });

  resetSeenBtn.addEventListener('click', () => {
    chrome.storage.local.set(
      { [RULES.LOCAL_STORAGE_KEYS.SEEN_POSTS]: {} },
      () => {
        refreshSeenCount();
        refreshStatus();
      },
    );
  });

  openFriendsBtn.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      const targetUrl = FEED_URL.buildFriendsFeedUrl(activeTab && activeTab.url);

      if (activeTab && typeof activeTab.id === 'number') {
        chrome.tabs.update(activeTab.id, { url: targetUrl });
      } else {
        chrome.tabs.create({ url: targetUrl });
      }
      window.close();
    });
  });
})();
