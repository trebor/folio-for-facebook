'use strict';

const BAR_ID = 'fbfo-pager-bar';
const EMPTY_NOTICE_ID = 'fbfo-empty-notice';
const HELP_MODAL_ID = 'fbfo-help-modal';

const ICONS = {
  bookmark:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  eye:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  reset:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
  sidebar:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>',
  layout:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/></svg>',
  help:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
};

function setTextIfChanged(el, text) {
  if (el && el.textContent !== text) {
    el.textContent = text;
  }
}

function setAttrIfChanged(el, name, value) {
  if (el && el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

/**
 * Creates the in-page Folio overlay UI controller (vertical icon pill,
 * mindful All caught up end card, and Help & shortcuts modal).
 * @param {{
 *   onKeepUnseen: () => void,
 *   onToggleHideSeen: () => void,
 *   onResetSeen: () => void,
 *   onToggleSidebar: () => void,
 *   onToggleMode: () => void,
 *   onCloseTab: () => void,
 *   onLoadMore: () => void,
 *   onShowSeenFromEnd: () => void,
 * }} handlers
 */
function createOverlayUi(handlers) {
  let barEl = null;
  let endCardEl = null;
  let helpModalEl = null;
  let helpOpen = false;

  function ensureBar() {
    if (!barEl) {
      barEl = document.createElement('div');
      barEl.id = BAR_ID;
      barEl.className = 'fbfo-bar';
      barEl.innerHTML = [
        '<div class="fbfo-bar-group" data-fbfo-nav-group="true">',
        '  <span class="fbfo-counter-wrap">',
        '    <span class="fbfo-counter" data-fbfo-counter="true" title="0 / 0">',
        '      <span class="fbfo-counter-cur" data-fbfo-counter-cur="true">0</span>',
        '      <span class="fbfo-counter-sep" aria-hidden="true"></span>',
        '      <span class="fbfo-counter-tot" data-fbfo-counter-tot="true">0</span>',
        '    </span>',
        '    <span class="fbfo-seen-dot" data-fbfo-seen-badge="true" data-fbfo-seen="false" title="Unseen"></span>',
        '  </span>',
        '</div>',
        '<div class="fbfo-bar-controls">',
        `  <button type="button" class="fbfo-btn" data-fbfo-action="keep-unseen" title="Keep post unseen (U)" aria-label="Keep post unseen (U)">${ICONS.bookmark}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-hide-seen" title="Hide seen posts (H)" aria-label="Hide seen posts (H)">${ICONS.eyeOff}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="reset-seen" title="Reset seen posts" aria-label="Reset seen posts">${ICONS.reset}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-sidebar" title="Show Feeds menu (B)" aria-label="Show Feeds menu (B)">${ICONS.sidebar}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-mode" title="Switch to Feed view (F)" aria-label="Switch to Feed view (F)">${ICONS.layout}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-help" title="About Folio &amp; shortcuts" aria-label="About Folio and shortcuts">${ICONS.help}</button>`,
        '</div>',
      ].join('');

      barEl.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-fbfo-action]');
        if (!btn) return;
        btn.blur();
        const action = btn.getAttribute('data-fbfo-action');
        if (action === 'keep-unseen') handlers.onKeepUnseen();
        else if (action === 'toggle-hide-seen') handlers.onToggleHideSeen();
        else if (action === 'reset-seen') handlers.onResetSeen();
        else if (action === 'toggle-sidebar') handlers.onToggleSidebar();
        else if (action === 'toggle-mode') handlers.onToggleMode();
        else if (action === 'toggle-help') setHelpOpen(!helpOpen);
      });
    }

    if (!barEl.isConnected && document.body) {
      document.body.appendChild(barEl);
    }
  }

  function setHelpOpen(show) {
    helpOpen = Boolean(show);
    const helpBtn = barEl && barEl.querySelector('[data-fbfo-action="toggle-help"]');
    if (helpBtn) {
      helpBtn.classList.toggle('fbfo-btn-active', helpOpen);
    }

    if (!helpOpen) {
      if (helpModalEl) helpModalEl.remove();
      return;
    }

    if (!helpModalEl) {
      helpModalEl = document.createElement('div');
      helpModalEl.id = HELP_MODAL_ID;
      helpModalEl.className = 'fbfo-help-backdrop';
      helpModalEl.setAttribute('role', 'dialog');
      helpModalEl.setAttribute('aria-label', 'About Folio for Facebook');
      helpModalEl.innerHTML = [
        '<div class="fbfo-help-card">',
        '  <div class="fbfo-help-header">',
        '    <div>',
        '      <h2 class="fbfo-help-title">Folio for Facebook</h2>',
        '      <p class="fbfo-help-tagline">A calmer, one-post-at-a-time Friends feed reader.</p>',
        '    </div>',
        '    <button type="button" class="fbfo-help-close" data-fbfo-help-close="true" aria-label="Close help">&times;</button>',
        '  </div>',
        '  <ul class="fbfo-help-list">',
        '    <li><strong>One page at a time:</strong> Redirects Home to your Friends feed and shows one post per screen instead of endless scroll.</li>',
        '    <li><strong>Local seen tracking:</strong> Remembers viewed posts on your device so future visits skip them; posts seen this visit stay navigable with Back and Forward.</li>',
        '    <li><strong>Mindful finish:</strong> Ends each batch with an All caught up card so you can close the tab or load more intentionally.</li>',
        '  </ul>',
        '  <p class="fbfo-help-section-title">Keyboard shortcuts</p>',
        '  <div class="fbfo-help-keys">',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">\u2192</kbd><kbd class="fbfo-kbd">Space</kbd> Next post</span>',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">\u2190</kbd> Previous post</span>',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">U</kbd> Keep unseen</span>',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">H</kbd> Hide / show seen</span>',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">B</kbd> Toggle sidebar</span>',
        '    <span class="fbfo-help-key-row"><kbd class="fbfo-kbd">F</kbd> Folio / Feed view</span>',
        '  </div>',
        '</div>',
      ].join('');

      helpModalEl.addEventListener('click', (event) => {
        if (
          event.target === helpModalEl ||
          event.target.closest('[data-fbfo-help-close]')
        ) {
          setHelpOpen(false);
        }
      });
    }

    if (!helpModalEl.isConnected && document.body) {
      document.body.appendChild(helpModalEl);
    }
  }

  function isHelpOpen() {
    return helpOpen;
  }

  /**
   * Updates the vertical icon pill state without unnecessary DOM mutations.
   * @param {{
   *   singlePostMode: boolean,
   *   hideSeenPosts: boolean,
   *   hideFeedsSidebar: boolean,
   *   seenCount: number,
   *   pendingAdvance: boolean,
   *   activePos: number,
   *   totalEligible: number,
   *   activeIsSeen: boolean,
   *   activeHasId: boolean,
   *   isKeptUnseen: boolean,
   * }} vm
   */
  function syncBar(vm) {
    ensureBar();

    const navGroup = barEl.querySelector('[data-fbfo-nav-group]');
    const counterEl = barEl.querySelector('[data-fbfo-counter]');
    const counterCurEl = barEl.querySelector('[data-fbfo-counter-cur]');
    const counterTotEl = barEl.querySelector('[data-fbfo-counter-tot]');
    const seenBadgeEl = barEl.querySelector('[data-fbfo-seen-badge]');
    const keepUnseenBtn = barEl.querySelector('[data-fbfo-action="keep-unseen"]');
    const hideSeenBtn = barEl.querySelector('[data-fbfo-action="toggle-hide-seen"]');
    const resetSeenBtn = barEl.querySelector('[data-fbfo-action="reset-seen"]');
    const sidebarBtn = barEl.querySelector('[data-fbfo-action="toggle-sidebar"]');
    const modeBtn = barEl.querySelector('[data-fbfo-action="toggle-mode"]');

    if (hideSeenBtn) {
      hideSeenBtn.classList.toggle('fbfo-btn-active', vm.hideSeenPosts);
      const iconKey = vm.hideSeenPosts ? 'off' : 'on';
      if (hideSeenBtn.getAttribute('data-fbfo-icon') !== iconKey) {
        hideSeenBtn.innerHTML = vm.hideSeenPosts ? ICONS.eyeOff : ICONS.eye;
        hideSeenBtn.setAttribute('data-fbfo-icon', iconKey);
      }
      const label = vm.hideSeenPosts
        ? 'Hiding seen posts — click or press H to show all'
        : 'Showing all posts — click or press H to hide seen';
      setAttrIfChanged(hideSeenBtn, 'title', label);
      setAttrIfChanged(hideSeenBtn, 'aria-label', label);
    }

    if (resetSeenBtn) {
      const label =
        vm.seenCount > 0 ? `Reset seen posts (${vm.seenCount})` : 'Reset seen posts';
      setAttrIfChanged(resetSeenBtn, 'title', label);
      setAttrIfChanged(resetSeenBtn, 'aria-label', label);
      resetSeenBtn.disabled = vm.seenCount === 0;
    }

    if (sidebarBtn) {
      sidebarBtn.classList.toggle('fbfo-btn-active', !vm.hideFeedsSidebar);
      const label = vm.hideFeedsSidebar
        ? 'Show Feeds menu (B)'
        : 'Hide Feeds menu (B)';
      setAttrIfChanged(sidebarBtn, 'title', label);
      setAttrIfChanged(sidebarBtn, 'aria-label', label);
    }

    if (modeBtn) {
      modeBtn.classList.toggle('fbfo-btn-active', vm.singlePostMode);
      const label = vm.singlePostMode
        ? 'Switch to Feed view (F)'
        : 'Switch to Single-post view (F)';
      setAttrIfChanged(modeBtn, 'title', label);
      setAttrIfChanged(modeBtn, 'aria-label', label);
    }

    if (navGroup) navGroup.hidden = !vm.singlePostMode;
    if (keepUnseenBtn) {
      keepUnseenBtn.hidden = !vm.singlePostMode;
      keepUnseenBtn.disabled = !vm.activeHasId;
      keepUnseenBtn.classList.toggle('fbfo-btn-active', vm.isKeptUnseen);
      const label = vm.isKeptUnseen
        ? 'Keeping unseen — click or press U to undo'
        : 'Keep post unseen (U)';
      setAttrIfChanged(keepUnseenBtn, 'title', label);
      setAttrIfChanged(keepUnseenBtn, 'aria-label', label);
    }

    if (!vm.singlePostMode) return;

    if (counterEl && counterCurEl && counterTotEl) {
      if (vm.pendingAdvance) {
        setTextIfChanged(counterCurEl, '...');
        setTextIfChanged(counterTotEl, String(vm.totalEligible));
        setAttrIfChanged(counterEl, 'title', 'Loading more posts...');
      } else if (vm.atEndCard) {
        setTextIfChanged(counterCurEl, '\u2713');
        setTextIfChanged(counterTotEl, String(vm.totalEligible));
        setAttrIfChanged(counterEl, 'title', 'All caught up');
      } else if (vm.activePos !== -1) {
        const cur = String(vm.activePos + 1);
        const tot = String(vm.totalEligible);
        setTextIfChanged(counterCurEl, cur);
        setTextIfChanged(counterTotEl, tot);
        setAttrIfChanged(counterEl, 'title', `${cur} of ${tot}`);
      } else {
        setTextIfChanged(counterCurEl, '0');
        setTextIfChanged(counterTotEl, '0');
        setAttrIfChanged(counterEl, 'title', '0 of 0');
      }
    }

    if (seenBadgeEl) {
      setAttrIfChanged(
        seenBadgeEl,
        'data-fbfo-seen',
        vm.activeIsSeen ? 'true' : 'false',
      );
      setAttrIfChanged(
        seenBadgeEl,
        'title',
        vm.atEndCard ? 'All caught up' : vm.activeIsSeen ? 'Already seen' : 'Unseen',
      );
    }
  }

  /**
   * Shows or hides the mindful "You're all caught up" end-of-batch card.
   * @param {boolean} show
   * @param {{ subtitle?: string, loading?: boolean, canShowSeen?: boolean, hint?: string }} options
   */
  function syncEndCard(show, options) {
    if (!show) {
      if (endCardEl) endCardEl.remove();
      return;
    }

    if (!endCardEl) {
      endCardEl = document.createElement('div');
      endCardEl.id = EMPTY_NOTICE_ID;
      endCardEl.className = 'fbfo-empty-notice';
      endCardEl.innerHTML = [
        '<div class="fbfo-end-card">',
        '  <h2 class="fbfo-end-title">You\u2019re all caught up</h2>',
        '  <p class="fbfo-end-subtitle" data-fbfo-end-subtitle="true"></p>',
        '  <div class="fbfo-end-actions">',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-primary" data-fbfo-end-action="close-tab">Done for now</button>',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-secondary" data-fbfo-end-action="load-more">Load more posts</button>',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-secondary" data-fbfo-end-action="show-seen" hidden>Show seen posts</button>',
        '  </div>',
        '  <p class="fbfo-end-hint" data-fbfo-end-hint="true"></p>',
        '</div>',
      ].join('');

      endCardEl.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-fbfo-end-action]');
        if (!btn) return;
        btn.blur();
        const action = btn.getAttribute('data-fbfo-end-action');
        if (action === 'close-tab') handlers.onCloseTab();
        else if (action === 'load-more') handlers.onLoadMore();
        else if (action === 'show-seen') handlers.onShowSeenFromEnd();
      });
    }

    const subtitleEl = endCardEl.querySelector('[data-fbfo-end-subtitle]');
    const loadMoreBtn = endCardEl.querySelector('[data-fbfo-end-action="load-more"]');
    const showSeenBtn = endCardEl.querySelector('[data-fbfo-end-action="show-seen"]');
    const hintEl = endCardEl.querySelector('[data-fbfo-end-hint]');

    setTextIfChanged(subtitleEl, options.subtitle || '');
    if (loadMoreBtn) {
      loadMoreBtn.disabled = Boolean(options.loading);
      let btnText = 'Load more posts';
      if (options.loading) btnText = 'Loading more posts...';
      else if (options.hasMoreReady) btnText = 'Continue reading';
      setTextIfChanged(loadMoreBtn, btnText);
    }
    if (showSeenBtn) {
      showSeenBtn.hidden = !options.canShowSeen;
    }
    if (hintEl) {
      setTextIfChanged(hintEl, options.hint || '');
      hintEl.hidden = !options.hint;
    }

    if (!endCardEl.isConnected && document.body) {
      document.body.appendChild(endCardEl);
    }
  }

  function destroy() {
    if (barEl) barEl.remove();
    if (endCardEl) endCardEl.remove();
    if (helpModalEl) helpModalEl.remove();
    helpOpen = false;
  }

  return {
    syncBar,
    syncEndCard,
    setHelpOpen,
    isHelpOpen,
    destroy,
  };
}

const OVERLAY_UI = {
  createOverlayUi,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = OVERLAY_UI;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { OVERLAY_UI });
}
