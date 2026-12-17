'use strict';

/**
 * Single source of truth for in-app Help & shortcuts copy shared by the
 * toolbar popup and the in-page Help modal.
 */
const HELP_CONTENT = {
  title: 'Folio for Facebook',
  tagline: 'A calmer, one-post-at-a-time reader for Facebook.',
  bullets: [
    {
      lead: 'One post at a time:',
      text: 'Replaces endless scroll with a focused view of your chosen feed. Use the arrow buttons or keyboard to step through.',
    },
    {
      lead: 'Local seen tracking:',
      text: 'Skips posts from earlier visits while keeping this visit navigable with Back and Forward.',
    },
    {
      lead: 'Mindful finish:',
      text: 'Checks for more at the end of a batch and lets you close the tab cleanly when you are caught up.',
    },
  ],
  shortcutsTitle: 'Keyboard shortcuts',
  shortcuts: [
    { keys: ['\u2192', 'Space'], label: 'Next post', shortLabel: 'Next' },
    { keys: ['\u2190'], label: 'Previous post', shortLabel: 'Prev' },
    { keys: ['U'], label: 'Keep unseen', shortLabel: 'Keep unseen' },
    { keys: ['H'], label: 'Hide / show seen', shortLabel: 'Hide seen' },
    { keys: ['F'], label: 'Exit Folio', shortLabel: 'Exit Folio' },
  ],
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders the shared bullet list HTML.
 * @param {string} listClass
 * @returns {string}
 */
function renderBulletsHtml(listClass) {
  const items = HELP_CONTENT.bullets
    .map(
      (b) =>
        `<li><strong>${escapeHtml(b.lead)}</strong> ${escapeHtml(b.text)}</li>`,
    )
    .join('');
  return `<ul class="${listClass}">${items}</ul>`;
}

/**
 * Renders the shared keyboard shortcuts grid HTML.
 * @param {{ gridClass: string, rowClass?: string, kbdClass?: string, compact?: boolean }} opts
 * @returns {string}
 */
function renderShortcutsHtml(opts) {
  const { gridClass, rowClass = '', kbdClass = '', compact = false } = opts;
  const kbdAttr = kbdClass ? ` class="${kbdClass}"` : '';
  const rowAttr = rowClass ? ` class="${rowClass}"` : '';
  const sep = compact ? '/' : '';

  const rows = HELP_CONTENT.shortcuts
    .map((s) => {
      const keysHtml = s.keys
        .map((k) => `<kbd${kbdAttr}>${escapeHtml(k)}</kbd>`)
        .join(sep);
      const label = compact ? s.shortLabel : s.label;
      return `<span${rowAttr}>${keysHtml} ${escapeHtml(label)}</span>`;
    })
    .join('');

  return `<div class="${gridClass}">${rows}</div>`;
}

const HELP_API = {
  ...HELP_CONTENT,
  renderBulletsHtml,
  renderShortcutsHtml,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HELP_API;
} else {
  globalThis.FBFO = Object.assign(globalThis.FBFO || {}, {
    HELP_CONTENT: HELP_API,
  });
}
