# Privacy Policy for Folio for Facebook

**Effective date:** December 17, 2026

Folio for Facebook does not collect, transmit, sell, or share any personal data.

## Data stored locally in your browser

- **Extension settings** (`chrome.storage.sync`): stores your preferences (active state, chosen chronological feed filter, and hide seen posts) so Chrome can keep them consistent across your signed-in browsers.
- **Seen post identifiers** (`chrome.storage.local`): stores anonymized post identifiers (canonical Facebook post paths or one-way FNV-1a hashes, capped at 10,000 entries) locally on your device so previously viewed posts can be skipped on future visits. You can wipe this list at any time using **Clear seen posts** in the in-page control pill.
- **Per-tab session state** (`sessionStorage`): remembers whether Folio is paused in the current tab and the identifier of your active post so returning from a Reel or reloading restores your place. Cleared automatically when you close the tab.

## Network access and third parties

- Folio for Facebook makes **zero** external network requests.
- It runs only on `https://www.facebook.com/*` and `https://web.facebook.com/*` to open your chosen chronological Facebook feed and adjust the visual presentation of feed posts.
- No analytics, telemetry, tracking scripts, or third-party services are included.

## Contact

For questions or support, open an issue in the project repository.
