'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SEMVER_RE = /^\d+\.\d+\.\d+$/;

test('manifest.json and package.json share a valid SemVer version', () => {
  const root = path.resolve(__dirname, '..');
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'),
  );
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );

  assert.match(manifest.version, SEMVER_RE);
  assert.equal(manifest.version, pkg.version);
});

test('shared help-content.js is loaded by both manifest.json and popup.html with clean copy', () => {
  const root = path.resolve(__dirname, '..');
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'),
  );
  const popupHtml = fs.readFileSync(path.join(root, 'popup/popup.html'), 'utf8');
  const helpContent = require('../src/help-content');

  const contentScripts = manifest.content_scripts[0].js;
  assert.ok(contentScripts.includes('src/help-content.js'));
  assert.ok(
    contentScripts.indexOf('src/help-content.js') <
      contentScripts.indexOf('src/overlay-ui.js'),
  );
  assert.match(popupHtml, /src="\.\.\/src\/help-content\.js"/);

  const allCopy = [
    helpContent.title,
    helpContent.tagline,
    ...helpContent.bullets.map((b) => `${b.lead} ${b.text}`),
    ...helpContent.shortcuts.map((s) => `${s.label} ${s.shortLabel}`),
  ].join(' ');
  assert.doesNotMatch(allCopy, /[()—]/);
});
