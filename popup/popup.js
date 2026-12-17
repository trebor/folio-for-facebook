'use strict';

(() => {
  const { RULES } = globalThis.FBFO;

  const MESSAGE_GET_STATUS = 'GET_STATUS';

  const versionBadge = document.getElementById('version-badge');
  const statusText = document.getElementById('status-text');
  const toggleActive = document.getElementById('toggle-active');
  const toggleHideSeen = document.getElementById('toggle-hide-seen');
  const toggleHelpBtn = document.getElementById('toggle-help-btn');
  const helpPanel = document.getElementById('help-panel');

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
    if (!status.enabled || status.paused) {
      return 'Inactive · click the owl button to open';
    }
    if (!status.isFriendsFeed) return 'Click the owl button to open Folio';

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
    refreshStatus();
  });

  if (toggleHelpBtn && helpPanel) {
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
