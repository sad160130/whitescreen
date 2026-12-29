# Display Test by WhiteScreen.wiki

Local Chrome extension for fullscreen display checks: dead pixel sweep, backlight bleed, gray uniformity, and a video call fill light.

Version 0.1.0. Manifest V3. No build step.

## Load unpacked

1. Open Chrome or Chromium.
2. Go to `chrome://extensions`.
3. Turn on Developer mode.
4. Click Load unpacked.
5. Select this folder: `extensions/chrome-display-test`.
6. Open the Display Test popup from the toolbar and choose a check.

The popup opens `test.html` in a new tab. Tests run offline after the extension is loaded.

## Permissions

This extension requests zero permissions. The manifest has no `permissions`, no `host_permissions`, no background service worker, and no content scripts.

## Privacy

Display Test does not collect, store, or send personal data. It does not use analytics, remote fonts, remote scripts, or remote stylesheets. Test pages paint colors locally in the browser. Links to whitescreen.wiki open only if you click them.

## Zip packaging

From the repository root:

```bash
cd extensions/chrome-display-test
zip -r ../chrome-display-test.zip .
```

`manifest.json` must sit at the zip root, not inside a nested folder. Do not commit the zip.

## Chrome Web Store

Do not upload this build to the Chrome Web Store from this PR. This change only adds unpacked source files for local testing.

## Cost

Build and QA cost is $0. The extension is static HTML, CSS, JavaScript, and PNG icons. No paid APIs, no compile step, and no store listing fee is required to load it unpacked.
