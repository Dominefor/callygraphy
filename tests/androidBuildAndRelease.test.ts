import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBraceBalance,
  extractAndroidBlock,
  findBlockRange,
  patchBuildGradle,
  validatePatchedGradle,
} from '../scripts/patch-android-config.mjs';
import { GITHUB_REPO, GITHUB_RELEASES_URL, normalizeAppVersion } from '../src/config/appMeta';
import {
  fetchLatestApkRelease,
  formatApkSizeMb,
  isAndroidBrowser,
  parseGitHubApkRelease,
} from '../src/utils/apkRelease';

const CAPACITOR_SAMPLE_GRADLE = `apply plugin: 'com.android.application'

android {
    namespace = "ru.yume.calligraphy"
    compileSdk = rootProject.ext.compileSdkVersion
    defaultConfig {
        applicationId "ru.yume.calligraphy"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0"
        testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"
    }
    buildTypes {
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
    }
}

dependencies {
    implementation fileTree(dir: 'libs', include: ['*.jar'])
}
`;

test('patchBuildGradle inserts signingConfigs before buildTypes and places signingConfig only in buildTypes.release', () => {
  const patched = patchBuildGradle(CAPACITOR_SAMPLE_GRADLE, {
    versionCode: 17,
    versionName: '1.2.5',
  });

  assert.equal(checkBraceBalance(patched).balanced, true);
  assert.equal(validatePatchedGradle(patched), true);
  assert.match(patched, /versionCode 17/);
  assert.match(patched, /versionName "1\.2\.5"/);
  assert.match(patched, /def ksPath = System\.getenv\("KEYSTORE_FILE"\)/);
  assert.match(patched, /signingConfigs\.release\.storeFile != null/);

  const androidBlock = findBlockRange(patched, 'android');
  assert.ok(androidBlock);
  const sc = findBlockRange(patched, 'signingConfigs', androidBlock.innerStart, androidBlock.innerEnd);
  const bt = findBlockRange(patched, 'buildTypes', androidBlock.innerStart, androidBlock.innerEnd);
  assert.ok(sc && bt);
  assert.ok(sc.closeBraceIdx < bt.lineStart, 'signingConfigs must precede buildTypes');

  const matches = [...patched.matchAll(/\bsigningConfig\s+signingConfigs\.release\b/g)];
  assert.equal(matches.length, 1);

  const preview = extractAndroidBlock(patched);
  assert.ok(preview && preview.startsWith('android {'));
});

test('patchBuildGradle is idempotent and repairs previously misplaced signingConfig inside signingConfigs.release', () => {
  const once = patchBuildGradle(CAPACITOR_SAMPLE_GRADLE, { versionCode: 5, versionName: '1.2.0' });
  const twice = patchBuildGradle(once, { versionCode: 5, versionName: '1.2.0' });
  assert.equal(twice, once);

  const corrupted = `apply plugin: 'com.android.application'

android {
    defaultConfig {
        versionCode 1
        versionName "1.0"
    }
    signingConfigs {
        release {
            signingConfig signingConfigs.release
            def ksFile = System.getenv("KEYSTORE_FILE")
        }
    }
    buildTypes {
        release {
            minifyEnabled false
        }
    }
}
`;
  const repaired = patchBuildGradle(corrupted, { versionCode: 9, versionName: '1.3.0' });
  assert.equal(validatePatchedGradle(repaired), true);
  const matches = [...repaired.matchAll(/\bsigningConfig\s+signingConfigs\.release\b/g)];
  assert.equal(matches.length, 1);
});

test('GITHUB_REPO and Android browser detection distinguish Android web, native APK, and iOS/desktop', () => {
  assert.equal(GITHUB_REPO, 'Dominefor/callygraphy');
  assert.equal(GITHUB_RELEASES_URL, 'https://github.com/Dominefor/callygraphy/releases');
  assert.equal(normalizeAppVersion('v1.2.15'), '1.2.15');
  assert.equal(normalizeAppVersion('V1.0.3'), '1.0.3');
  assert.equal(normalizeAppVersion('  ', '1.2.0'), '1.2.0');

  const androidUA =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
  const iphoneUA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

  assert.equal(isAndroidBrowser(androidUA, false), true);
  assert.equal(isAndroidBrowser(androidUA, true), false);
  assert.equal(isAndroidBrowser(iphoneUA, false), false);
  assert.equal(formatApkSizeMb(15 * 1024 * 1024), '15.0 МБ');
});

test('parseGitHubApkRelease and fetchLatestApkRelease handle published, 404, missing asset, and offline states', async () => {
  const parsed = parseGitHubApkRelease({
    tag_name: 'v1.2.0',
    html_url: 'https://github.com/Dominefor/callygraphy/releases/tag/v1.2.0',
    assets: [
      {
        name: 'yume-calligraphy.apk',
        browser_download_url:
          'https://github.com/Dominefor/callygraphy/releases/download/v1.2.0/yume-calligraphy.apk',
        size: 10_485_760,
      },
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.tagName, 'v1.2.0');
  assert.equal(parsed.sizeLabel, '10.0 МБ');

  const available = await fetchLatestApkRelease({
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v1.2.0',
          assets: [
            {
              name: 'yume-calligraphy.apk',
              browser_download_url:
                'https://github.com/Dominefor/callygraphy/releases/download/v1.2.0/yume-calligraphy.apk',
              size: 8_388_608,
            },
          ],
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.equal(available.status, 'available');

  const notFound = await fetchLatestApkRelease({
    fetchImpl: (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
  });
  assert.equal(notFound.status, 'not_published');

  const noApkAsset = await fetchLatestApkRelease({
    fetchImpl: (async () =>
      new Response(JSON.stringify({ tag_name: 'v1.2.0', assets: [] }), { status: 200 })) as typeof fetch,
  });
  assert.equal(noApkAsset.status, 'not_published');

  const offline = await fetchLatestApkRelease({ isOnline: false });
  assert.equal(offline.status, 'offline');
});
