// Android 2.2.6 (versionCode 65) failed on EAS at :app:lintVitalRelease, 2026-12-10:
//   values-b+de/strings.xml: "NSPhotoLibraryUsageDescription" is translated here but not found
//   in default locale [ExtraTranslation]   (x5 - de, es, fr, pt, ru)
// The five files under locales/ were added for Apple guideline 5.1.1(ii) (commit 87ba384) as
// flat one-key objects. Expo's locale plugin hands every top-level key to BOTH platforms, so
// the iOS-only Info.plist key became an Android string resource with no English default, and
// release lint is fatal on that. Expo reads an `ios` / `android` section per file and gives
// each platform only its own section plus the top-level keys - so iOS keys go under `ios`.
//
// This runs Expo's own resolver (the function prebuild calls), not a re-implementation of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readMobile, MOBILE_ROOT } from './_ast.mjs';

const require = createRequire(import.meta.url);
const { getResolvedLocalesAsync } = require('@expo/config-plugins/build/utils/locales');

const locales = JSON.parse(readMobile('app.json')).expo.locales;
const IOS_ONLY = /^(NS|CF|UI|LS)[A-Za-z]+$/; // Info.plist key prefixes

test('no_ios_info_plist_key_reaches_android_string_resources', async () => {
  assert.ok(locales && Object.keys(locales).length > 0, 'app.json expo.locales is empty');
  const android = await getResolvedLocalesAsync(MOBILE_ROOT, locales, 'android');
  for (const [lang, strings] of Object.entries(android)) {
    const leaked = Object.keys(strings).filter((k) => IOS_ONLY.test(k));
    assert.deepEqual(leaked, [],
      `locales ${lang}: ${leaked.join(', ')} would become Android strings with no default - ` +
      'move them under "ios" in that locale file');
  }
});

test('ios_still_gets_the_localised_photo_purpose_string', async () => {
  const ios = await getResolvedLocalesAsync(MOBILE_ROOT, locales, 'ios');
  for (const lang of ['ru', 'es', 'pt', 'de', 'fr']) {
    const s = ios[lang]?.NSPhotoLibraryUsageDescription;
    assert.ok(typeof s === 'string' && s.includes('TrackMyRead'),
      `locales ${lang}: iOS lost NSPhotoLibraryUsageDescription (Apple 5.1.1(ii) needs it localised)`);
  }
});
