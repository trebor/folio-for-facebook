'use strict';

const BAR_ID = 'fbfo-pager-bar';
const LAUNCHER_ID = 'fbfo-launcher-btn';
const EMPTY_NOTICE_ID = 'fbfo-empty-notice';
const HELP_MODAL_ID = 'fbfo-help-modal';
const RESET_CONFIRM_MS = 3000;

const ICONS = {
  arrowLeft:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="11 6 5 12 11 18"/></svg>',
  arrowRight:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>',
  bookmark:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 19.5l-5-3.5-5 3.5V5.5a1.5 1.5 0 0 1 1.5-1.5h7a1.5 1.5 0 0 1 1.5 1.5z"/></svg>',
  eye:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12s3.2-6 8.5-6 8.5 6 8.5 6-3.2 6-8.5 6-8.5-6-8.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg>',
  eyeOff:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.8 16.8A8.3 8.3 0 0 1 12 18c-5.3 0-8.5-6-8.5-6a14.8 14.8 0 0 1 3.7-4.3"/><path d="M10.4 6.2A7.5 7.5 0 0 1 12 6c5.3 0 8.5 6 8.5 6a14.8 14.8 0 0 1-1.9 2.6"/><line x1="4" y1="4" x2="20" y2="20"/></svg>',
  reset:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="4.5 5.5 4.5 10 9 10"/><path d="M6.1 14.5a6.5 6.5 0 1 0 1.4-6.9L4.5 10"/></svg>',
  home:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5L12 3.5l8.5 7"/><path d="M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5"/><path d="M9.5 20.5v-5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.5"/></svg>',
  help:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9.7 9.6a2.3 2.3 0 0 1 4.5.8c0 1.5-2.2 2.2-2.2 2.2"/><line x1="12" y1="15.8" x2="12.01" y2="15.8"/></svg>',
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

function setTooltip(el, label) {
  if (!el) return;
  setAttrIfChanged(el, 'data-fbfo-tooltip', label);
  setAttrIfChanged(el, 'aria-label', label);
  if (el.hasAttribute('title')) {
    el.removeAttribute('title');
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
  let resetArmed = false;
  let resetArmTimer = null;
  let lastSeenCount = 0;

  function formatClearLabel(count, armed) {
    if (count === 0) return 'Clear seen posts';
    const noun = count === 1 ? 'post' : 'posts';
    return armed
      ? `Click again to clear ${count} seen ${noun}. Cannot be undone.`
      : `Clear ${count} seen ${noun}. Cannot be undone.`;
  }

  function disarmReset() {
    if (resetArmTimer !== null) {
      window.clearTimeout(resetArmTimer);
      resetArmTimer = null;
    }
    if (!resetArmed) return;
    resetArmed = false;
    const resetBtn = barEl && barEl.querySelector('[data-fbfo-action="reset-seen"]');
    if (resetBtn) {
      resetBtn.classList.remove('fbfo-btn-danger-armed');
      setTooltip(resetBtn, formatClearLabel(lastSeenCount, false));
    }
  }

  function handleResetClick() {
    if (lastSeenCount === 0) return;
    if (!resetArmed) {
      resetArmed = true;
      const resetBtn =
        barEl && barEl.querySelector('[data-fbfo-action="reset-seen"]');
      if (resetBtn) {
        resetBtn.classList.add('fbfo-btn-danger-armed');
        setTooltip(resetBtn, formatClearLabel(lastSeenCount, true));
      }
      resetArmTimer = window.setTimeout(disarmReset, RESET_CONFIRM_MS);
      return;
    }
    disarmReset();
    handlers.onResetSeen();
  }

  function ensureBar() {
    if (!barEl) {
      barEl = document.createElement('div');
      barEl.id = BAR_ID;
      barEl.className = 'fbfo-bar';
      barEl.innerHTML = [
        '<div class="fbfo-bar-group" data-fbfo-nav-group="true">',
        '  <span class="fbfo-counter-wrap">',
        '    <span class="fbfo-counter" data-fbfo-counter="true" data-fbfo-tooltip="0 of 0">',
        '      <span class="fbfo-counter-cur" data-fbfo-counter-cur="true">0</span>',
        '      <span class="fbfo-counter-sep" aria-hidden="true"></span>',
        '      <span class="fbfo-counter-tot" data-fbfo-counter-tot="true">0</span>',
        '    </span>',
        '    <span class="fbfo-seen-dot" data-fbfo-seen-badge="true" data-fbfo-seen="false" data-fbfo-tooltip="Unseen"></span>',
        '  </span>',
        '</div>',
        '<div class="fbfo-bar-section" data-fbfo-nav-actions="true">',
        `  <button type="button" class="fbfo-btn fbfo-btn-nav-prev" data-fbfo-action="prev" data-fbfo-tooltip="Previous post. Shortcut: \u2190" aria-label="Previous post. Shortcut: Left arrow">${ICONS.arrowLeft}</button>`,
        `  <button type="button" class="fbfo-btn fbfo-btn-nav-next" data-fbfo-action="next" data-fbfo-tooltip="Next post. Shortcut: \u2192 or Space" aria-label="Next post. Shortcut: Right arrow or Space">${ICONS.arrowRight}</button>`,
        '</div>',
        '<div class="fbfo-bar-section">',
        `  <button type="button" class="fbfo-btn" data-fbfo-action="keep-unseen" data-fbfo-tooltip="Keep this post unseen. Shortcut: U" aria-label="Keep this post unseen. Shortcut: U">${ICONS.bookmark}</button>`,
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-hide-seen" data-fbfo-tooltip="Hiding seen posts. Click or press H to show all" aria-label="Hiding seen posts. Click or press H to show all">${ICONS.eyeOff}</button>`,
        `  <button type="button" class="fbfo-btn fbfo-btn-danger" data-fbfo-action="reset-seen" data-fbfo-tooltip="Clear seen posts" aria-label="Clear seen posts">${ICONS.reset}</button>`,
        '</div>',
        '<div class="fbfo-bar-section fbfo-bar-section-last">',
        `  <button type="button" class="fbfo-btn" data-fbfo-action="toggle-help" data-fbfo-tooltip="About Folio &amp; shortcuts" aria-label="About Folio and shortcuts">${ICONS.help}</button>`,
        `  <button type="button" class="fbfo-btn fbfo-btn-power" data-fbfo-action="toggle-mode" data-fbfo-tooltip="Exit Folio and return to Facebook Home. Shortcut: F" aria-label="Exit Folio and return to Facebook Home. Shortcut: F">${ICONS.home}</button>`,
        '</div>',
      ].join('');

      barEl.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-fbfo-action]');
        if (!btn) return;
        btn.blur();
        const action = btn.getAttribute('data-fbfo-action');
        if (action === 'prev') {
          disarmReset();
          if (typeof handlers.onPrev === 'function') handlers.onPrev();
        } else if (action === 'next') {
          disarmReset();
          if (typeof handlers.onNext === 'function') handlers.onNext();
        } else if (action === 'keep-unseen') {
          disarmReset();
          handlers.onKeepUnseen();
        } else if (action === 'toggle-hide-seen') {
          disarmReset();
          handlers.onToggleHideSeen();
        } else if (action === 'reset-seen') {
          handleResetClick();
        } else if (action === 'toggle-mode') {
          disarmReset();
          handlers.onToggleMode();
        } else if (action === 'toggle-help') {
          disarmReset();
          setHelpOpen(!helpOpen);
        }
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
      const helpContent = globalThis.FBFO && globalThis.FBFO.HELP_CONTENT;
      const title = helpContent ? helpContent.title : 'Folio for Facebook';
      const tagline = helpContent
        ? helpContent.tagline
        : 'A calmer, one-post-at-a-time reader for Facebook.';
      const bulletsHtml = helpContent
        ? helpContent.renderBulletsHtml('fbfo-help-list')
        : '';
      const shortcutsTitle = helpContent
        ? helpContent.shortcutsTitle
        : 'Keyboard shortcuts';
      const shortcutsHtml = helpContent
        ? helpContent.renderShortcutsHtml({
            gridClass: 'fbfo-help-keys',
            rowClass: 'fbfo-help-key-row',
            kbdClass: 'fbfo-kbd',
          })
        : '';

      helpModalEl = document.createElement('div');
      helpModalEl.id = HELP_MODAL_ID;
      helpModalEl.className = 'fbfo-help-backdrop';
      helpModalEl.setAttribute('role', 'dialog');
      helpModalEl.setAttribute('aria-label', `About ${title}`);
      helpModalEl.innerHTML = [
        '<div class="fbfo-help-card">',
        '  <div class="fbfo-help-header">',
        '    <div>',
        `      <h2 class="fbfo-help-title">${title}</h2>`,
        `      <p class="fbfo-help-tagline">${tagline}</p>`,
        '    </div>',
        '    <button type="button" class="fbfo-help-close" data-fbfo-help-close="true" aria-label="Close help">&times;</button>',
        '  </div>',
        bulletsHtml,
        `  <p class="fbfo-help-section-title">${shortcutsTitle}</p>`,
        shortcutsHtml,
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
   *   unreadCount?: number,
   *   activeIsSeen: boolean,
   *   activeHasId: boolean,
   *   isKeptUnseen: boolean,
   * }} vm
   */
  function syncBar(vm) {
    ensureBar();

    const navGroup = barEl.querySelector('[data-fbfo-nav-group]');
    const navActions = barEl.querySelector('[data-fbfo-nav-actions]');
    const prevBtn = barEl.querySelector('[data-fbfo-action="prev"]');
    const nextBtn = barEl.querySelector('[data-fbfo-action="next"]');
    const counterEl = barEl.querySelector('[data-fbfo-counter]');
    const counterCurEl = barEl.querySelector('[data-fbfo-counter-cur]');
    const counterTotEl = barEl.querySelector('[data-fbfo-counter-tot]');
    const seenBadgeEl = barEl.querySelector('[data-fbfo-seen-badge]');
    const keepUnseenBtn = barEl.querySelector('[data-fbfo-action="keep-unseen"]');
    const hideSeenBtn = barEl.querySelector('[data-fbfo-action="toggle-hide-seen"]');
    const resetSeenBtn = barEl.querySelector('[data-fbfo-action="reset-seen"]');
    const modeBtn = barEl.querySelector('[data-fbfo-action="toggle-mode"]');

    if (hideSeenBtn) {
      // Quiet neutral in default (hiding seen); highlight only when overridden to show seen.
      const showingAll = !vm.hideSeenPosts;
      hideSeenBtn.classList.toggle('fbfo-btn-active', showingAll);
      const iconKey = vm.hideSeenPosts ? 'off' : 'on';
      if (hideSeenBtn.getAttribute('data-fbfo-icon') !== iconKey) {
        hideSeenBtn.innerHTML = vm.hideSeenPosts ? ICONS.eyeOff : ICONS.eye;
        hideSeenBtn.setAttribute('data-fbfo-icon', iconKey);
      }
      const label = vm.hideSeenPosts
        ? 'Hiding seen posts. Click or press H to show all'
        : 'Showing all posts. Click or press H to hide seen';
      setTooltip(hideSeenBtn, label);
    }

    lastSeenCount = vm.seenCount;
    if (resetSeenBtn) {
      if (vm.seenCount === 0 && resetArmed) {
        disarmReset();
      }
      if (!resetArmed) {
        setTooltip(resetSeenBtn, formatClearLabel(vm.seenCount, false));
      }
      resetSeenBtn.disabled = vm.seenCount === 0;
    }

    if (modeBtn) {
      setTooltip(modeBtn, 'Exit Folio and return to Facebook Home. Shortcut: F');
    }

    if (navGroup) navGroup.hidden = !vm.singlePostMode;
    if (navActions) navActions.hidden = !vm.singlePostMode;
    if (keepUnseenBtn) {
      keepUnseenBtn.hidden = !vm.singlePostMode;
      keepUnseenBtn.disabled = !vm.activeHasId;
      keepUnseenBtn.classList.toggle('fbfo-btn-active', vm.isKeptUnseen);
      const label = vm.isKeptUnseen
        ? 'Keeping unseen. Click or press U to undo'
        : 'Keep this post unseen. Shortcut: U';
      setTooltip(keepUnseenBtn, label);
    }

    if (!vm.singlePostMode) return;

    if (prevBtn) {
      prevBtn.disabled = Boolean(vm.pendingAdvance || !vm.canGoPrev);
    }
    if (nextBtn) {
      nextBtn.disabled = Boolean(
        vm.pendingAdvance || vm.atEndCard || vm.totalEligible === 0,
      );
    }

    if (counterEl && counterCurEl && counterTotEl) {
      const unreadCount = Number(vm.unreadCount) || 0;
      const hasUnread = unreadCount > 0;
      setAttrIfChanged(
        counterEl,
        'data-fbfo-has-unread',
        hasUnread ? 'true' : 'false',
      );
      if (vm.pendingAdvance) {
        setTextIfChanged(counterCurEl, '...');
        setTextIfChanged(counterTotEl, String(vm.totalEligible));
        setTooltip(counterEl, 'Loading more posts');
      } else if (vm.atEndCard) {
        setTextIfChanged(counterCurEl, '\u2713');
        setTextIfChanged(counterTotEl, String(vm.totalEligible));
        setTooltip(counterEl, 'All caught up');
      } else if (vm.activePos !== -1) {
        const cur = String(vm.activePos + 1);
        const tot = String(vm.totalEligible);
        setTextIfChanged(counterCurEl, cur);
        setTextIfChanged(counterTotEl, tot);
        setTooltip(
          counterEl,
          hasUnread
            ? `${cur} of ${tot} \u00b7 ${unreadCount} more unread`
            : `${cur} of ${tot}`,
        );
      } else {
        setTextIfChanged(counterCurEl, '0');
        setTextIfChanged(counterTotEl, '0');
        setTooltip(counterEl, '0 of 0');
      }
    }

    if (seenBadgeEl) {
      setAttrIfChanged(
        seenBadgeEl,
        'data-fbfo-seen',
        vm.activeIsSeen ? 'true' : 'false',
      );
      setTooltip(
        seenBadgeEl,
        vm.atEndCard ? 'All caught up' : vm.activeIsSeen ? 'Already seen' : 'Unseen',
      );
    }
  }

  /**
   * Shows or hides the mindful end-of-batch / loading / unloaded-post status card.
   * @param {boolean} show
   * @param {{ checking?: boolean, loading?: boolean, unloadedPost?: boolean, feedLabel?: string, postUrl?: string | null, title?: string, subtitle?: string, hint?: string }} options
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
      const iconUrl =
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.getURL === 'function'
          ? chrome.runtime.getURL('icons/icon128.png')
          : '';
      endCardEl.innerHTML = [
        '<div class="fbfo-end-card">',
        iconUrl
          ? `  <img class="fbfo-end-icon" src="${iconUrl}" alt="" width="56" height="56" />`
          : '',
        '  <div class="fbfo-end-feed" data-fbfo-end-feed="true" hidden></div>',
        '  <div class="fbfo-spinner" data-fbfo-end-spinner="true" hidden></div>',
        '  <h2 class="fbfo-end-title" data-fbfo-end-title="true">You\u2019re all caught up</h2>',
        '  <p class="fbfo-end-subtitle" data-fbfo-end-subtitle="true"></p>',
        '  <div class="fbfo-end-actions" data-fbfo-end-actions="true">',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-primary" data-fbfo-end-action="close-tab">Close Tab</button>',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-secondary" data-fbfo-end-action="load-more">Check for more posts</button>',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-primary" data-fbfo-end-action="skip-post" hidden>Skip to next post</button>',
        '    <button type="button" class="fbfo-end-btn fbfo-end-btn-secondary" data-fbfo-end-action="open-post" hidden>Open on Facebook</button>',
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
        else if (action === 'skip-post' && typeof handlers.onSkipPost === 'function') {
          handlers.onSkipPost();
        } else if (action === 'open-post') {
          const url = btn.getAttribute('data-fbfo-post-url');
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
        }
      });
    }

    const cardEl = endCardEl.querySelector('.fbfo-end-card');
    const feedEl = endCardEl.querySelector('[data-fbfo-end-feed]');
    const spinnerEl = endCardEl.querySelector('[data-fbfo-end-spinner]');
    const titleEl = endCardEl.querySelector('[data-fbfo-end-title]');
    const subtitleEl = endCardEl.querySelector('[data-fbfo-end-subtitle]');
    const actionsEl = endCardEl.querySelector('[data-fbfo-end-actions]');
    const closeTabBtn = endCardEl.querySelector('[data-fbfo-end-action="close-tab"]');
    const loadMoreBtn = endCardEl.querySelector('[data-fbfo-end-action="load-more"]');
    const skipPostBtn = endCardEl.querySelector('[data-fbfo-end-action="skip-post"]');
    const openPostBtn = endCardEl.querySelector('[data-fbfo-end-action="open-post"]');
    const hintEl = endCardEl.querySelector('[data-fbfo-end-hint]');

    const isBusy = Boolean(options.checking || options.loading);
    const isUnloaded = Boolean(options.unloadedPost);
    if (cardEl) {
      cardEl.classList.toggle('fbfo-end-card--busy', isBusy);
      cardEl.classList.toggle('fbfo-end-card--muted', isUnloaded);
    }
    if (feedEl) {
      const feedLabel = options.feedLabel || '';
      setTextIfChanged(feedEl, feedLabel);
      feedEl.hidden = !feedLabel;
    }
    if (spinnerEl) {
      spinnerEl.hidden = !isBusy;
    }
    setTextIfChanged(titleEl, options.title || 'You\u2019re all caught up');
    if (subtitleEl) {
      const sub = options.subtitle || '';
      setTextIfChanged(subtitleEl, sub);
      subtitleEl.hidden = !sub;
    }
    if (actionsEl) {
      actionsEl.hidden = isBusy;
    }
    if (closeTabBtn) {
      closeTabBtn.hidden = isUnloaded;
    }
    if (loadMoreBtn) {
      loadMoreBtn.hidden = isUnloaded;
      loadMoreBtn.disabled = isBusy;
      setTextIfChanged(loadMoreBtn, 'Check for more posts');
    }
    if (skipPostBtn) {
      skipPostBtn.hidden = !isUnloaded;
    }
    if (openPostBtn) {
      const hasUrl = isUnloaded && Boolean(options.postUrl);
      openPostBtn.hidden = !hasUrl;
      if (hasUrl) {
        setAttrIfChanged(openPostBtn, 'data-fbfo-post-url', options.postUrl);
      } else {
        openPostBtn.removeAttribute('data-fbfo-post-url');
      }
    }
    if (hintEl) {
      setTextIfChanged(hintEl, options.hint || '');
      hintEl.hidden = !options.hint;
    }

    if (!endCardEl.isConnected && document.body) {
      if (barEl && barEl.parentNode === document.body) {
        document.body.insertBefore(endCardEl, barEl);
      } else {
        document.body.appendChild(endCardEl);
      }
    }
  }

  function destroy() {
    disarmReset();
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

/**
 * Creates the single collapsed 48px circular Folio owl button shown in the
 * top-right corner whenever Folio Mode is off (normal Facebook).
 * @param {() => void} onEnterFolio
 */
function createFolioLauncher(onEnterFolio) {
  let btnEl = null;

  function show() {
    if (!btnEl) {
      btnEl = document.createElement('button');
      btnEl.id = LAUNCHER_ID;
      btnEl.type = 'button';
      btnEl.className = 'fbfo-launcher';
      setTooltip(btnEl, 'Open Folio');

      const img = document.createElement('img');
      img.alt = 'Folio';
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.getURL === 'function'
      ) {
        img.src = chrome.runtime.getURL('icons/icon48.png');
      }
      btnEl.appendChild(img);

      btnEl.addEventListener('click', () => {
        btnEl.blur();
        onEnterFolio();
      });
    }

    if (!btnEl.isConnected && document.body) {
      document.body.appendChild(btnEl);
    }
  }

  function hide() {
    if (btnEl) btnEl.remove();
  }

  return { show, hide };
}

const OVERLAY_UI = {
  createOverlayUi,
  createFolioLauncher,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = OVERLAY_UI;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, { OVERLAY_UI });
}
