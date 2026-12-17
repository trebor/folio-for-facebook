# Folio for Facebook

Chrome extension (Manifest V3) for a calmer, more mindful check-in on Facebook. Redirects Home to the built-in Friends feed (`?filter=friends&sk=h_chr`), presents one post at a time in a full-bleed two-column reader with `←` / `→` / `Space` navigation, tracks seen posts locally, and ends each batch with an **All caught up** card so you can step away cleanly.

## Load locally in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder (`/Users/trebor/src/fb-friends-only`).
4. Pin **Folio for Facebook** in the Chrome toolbar to access controls.

## Controls

- **Enable on Friends feed**: turns the extension on or off.
- **Redirect Home to Friends feed**: sends `facebook.com/` straight to the Friends feed when enabled. Explicit filter views like `/?filter=groups` stay untouched.
- **Single-post view (`←` / `→` / `Space`)**: shows one post at a time with a two-column full-bleed layout on landscape screens and a compact vertical icon pill in the top-right corner.
- **Hide seen posts**: hides posts seen in previous visits while keeping posts viewed during the current visit navigable with Back and Forward. Use the bookmark icon (**Keep unseen**, `U`) to keep an individual post unread across refreshes, or the reset icon (**Reset seen**) to clear all history.
- **Power / Exit Folio (`F`)**: restores normal Facebook (including the Feeds sidebar and Home navigation) and collapses the pill to a single `48px` owl button so you can jump back into Folio from any Facebook page.
- **All caught up**: at the end of loaded posts, choose **Done for now** to close the tab or **Load more posts** to fetch another batch.

## Tests & Chrome Web Store packaging

```bash
npm test
npm run zip
```

`npm run zip` creates a clean upload archive at `dist/folio-for-facebook-v<version>.zip` containing only `manifest.json`, `icons/`, `popup/`, and `src/`. See [PRIVACY.md](PRIVACY.md) for the privacy policy.
