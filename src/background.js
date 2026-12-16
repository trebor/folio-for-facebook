'use strict';

const MESSAGE_CLOSE_TAB = 'CLOSE_ACTIVE_TAB';

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== MESSAGE_CLOSE_TAB) return false;
  if (sender && sender.tab && typeof sender.tab.id === 'number') {
    chrome.tabs.remove(sender.tab.id);
  }
  return false;
});
