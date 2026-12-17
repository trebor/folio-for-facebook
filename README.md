<p align="center">
  <img src="icons/icon128.png" alt="Folio for Facebook" width="84" height="84" />
</p>

<h1 align="center">Folio for Facebook</h1>

A Chrome extension for a calmer, more mindful check-in on Facebook. Folio opens your chosen chronological Facebook feed one post at a time in a full-bleed two-column reader, tracks seen posts locally on your device, and ends each batch cleanly so you can step away.

## Install in Chrome

1. Download the latest zip from [Releases](https://github.com/trebor/folio-for-facebook/releases/latest) and unzip it into a folder you will keep.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** in the top-right corner.
4. Click **Load unpacked** in the top-left corner and select the unzipped folder containing `manifest.json`.
5. Open `facebook.com` and refresh the page. Folio activates automatically.

To update later, unzip the new release over the same folder and click the refresh icon on the Folio card in `chrome://extensions`.

## Toolbar menu

Click the Folio icon in the Chrome toolbar to adjust settings:

- **Active:** Switch between Folio and regular Facebook.
- **Hide seen posts:** Skip posts you read on earlier visits while keeping posts from the current visit navigable with Back and Forward.
- **Feed:** Pick which chronological Facebook feed to read: **All**, **Favorites**, **Friends**, **Groups**, or **Pages**. Defaults to **All**.
- **Help & shortcuts:** Quick overview and keyboard shortcut reference.

## In-page controls and shortcuts

A compact vertical pill in the top-right corner keeps reading controls within reach:

- **Counter and status dot:** Shows your position in the current batch and whether the active post was already seen.
- **Previous and Next arrows:** Step backward (`←`) or forward (`→`, coral button) through posts one at a time.
- **Bookmark icon:** Keep this post unseen across visits. Shortcut: `U`.
- **Eye icon:** Toggle hiding seen posts on or off. Shortcut: `H`.
- **Clear icon:** Wipe all locally stored seen history. Click twice to confirm. Cannot be undone.
- **Question icon:** Open the in-page Help and shortcuts modal.
- **Power icon:** Exit Folio, return to regular Facebook Home, and collapse the pill to a single owl button so you can jump back into Folio from any Facebook page. Shortcut: `F`.

Navigation shortcuts:

- `→` or `Space`: Next post
- `←`: Previous post

When you advance past the last loaded post, Folio automatically checks Facebook for more and jumps straight to the next post if more arrive. When nothing else is available, Folio shows a status card with **Close Tab** to step away or **Check for more posts** to try again. If Facebook leaves a post slot blank, Folio shows a numbered fallback card so your place in the feed stays intact.

## Development and packaging

```bash
npm test
npm run zip
```

`npm run zip` creates a Chrome Web Store upload archive at `dist/folio-for-facebook-v<version>.zip` containing only `manifest.json`, `icons/`, `popup/`, and `src/`. See [PRIVACY.md](PRIVACY.md) for the privacy policy.
