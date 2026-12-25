import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Scan Gradle/Groovy source while respecting comments and string literals,
 * calling onToken(idx, ch, depth) for every non-comment/non-string character
 * where `depth` is the brace nesting depth BEFORE processing `ch`.
 */
function scanGradle(source, startIdx, endIdx, onChar) {
  let depth = 0;
  let i = startIdx;
  let inLineComment = false;
  let inBlockComment = false;
  let quoteChar = null;

  while (i < endIdx) {
    const ch = source[i];
    const next = i + 1 < endIdx ? source[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (quoteChar) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quoteChar) {
        quoteChar = null;
      }
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      i++;
      continue;
    }

    const res = onChar?.(i, ch, depth);
    if (res === false) {
      return depth;
    }

    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth < 0) {
        return depth;
      }
    }
    i++;
  }

  return depth;
}

/**
 * Compute overall brace balance ignoring strings and comments.
 * Returns { balanced: boolean, minDepth: number, finalDepth: number }.
 */
export function checkBraceBalance(source) {
  let minDepth = 0;
  const finalDepth = scanGradle(source, 0, source.length, (_idx, ch, depth) => {
    if (ch === '}' && depth - 1 < minDepth) {
      minDepth = depth - 1;
    }
  });
  return {
    balanced: finalDepth === 0 && minDepth === 0,
    minDepth,
    finalDepth,
  };
}

/**
 * Find a direct-child Groovy/Gradle block `<blockName> { ... }` within [searchStart, searchEnd].
 * Brace-depth counting ensures nested blocks of the same name at deeper levels are never matched.
 */
export function findBlockRange(source, blockName, searchStart = 0, searchEnd = source.length) {
  let foundHeaderStart = -1;
  let openBraceIdx = -1;
  let closeBraceIdx = -1;

  const escaped = blockName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headerRe = new RegExp(`^${escaped}\\s*\\{`);

  scanGradle(source, searchStart, searchEnd, (idx, ch, depth) => {
    if (openBraceIdx === -1) {
      if (depth === 0 && ch === blockName[0]) {
        const prev = idx > searchStart ? source[idx - 1] : '';
        if (!prev || !/[A-Za-z0-9_$.]/.test(prev)) {
          const slice = source.slice(idx, Math.min(searchEnd, idx + blockName.length + 32));
          if (headerRe.test(slice)) {
            foundHeaderStart = idx;
            openBraceIdx = source.indexOf('{', idx);
          }
        }
      }
      return true;
    }

    if (idx > openBraceIdx && ch === '}' && depth === 1) {
      closeBraceIdx = idx;
      return false;
    }
    return true;
  });

  if (foundHeaderStart === -1 || openBraceIdx === -1 || closeBraceIdx === -1) {
    return null;
  }

  // Determine start of line containing foundHeaderStart and its indentation
  const lastNewline = source.lastIndexOf('\n', foundHeaderStart - 1);
  const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;
  const indentMatch = source.slice(lineStart, foundHeaderStart).match(/^[ \t]*/);
  const indent = indentMatch ? indentMatch[0] : '';

  return {
    lineStart,
    headerStart: foundHeaderStart,
    openBraceIdx,
    innerStart: openBraceIdx + 1,
    innerEnd: closeBraceIdx,
    closeBraceIdx,
    indent,
  };
}

function buildCanonicalSigningConfigsBlock(indent = '    ') {
  const i1 = indent;
  const i2 = indent + '    ';
  const i3 = indent + '        ';
  const i4 = indent + '            ';
  return [
    `${i1}signingConfigs {`,
    `${i2}release {`,
    `${i3}def ksPath = System.getenv("KEYSTORE_FILE")`,
    `${i3}if (ksPath != null && !ksPath.isEmpty() && file(ksPath).exists()) {`,
    `${i4}storeFile file(ksPath)`,
    `${i4}storePassword System.getenv("KEYSTORE_PASSWORD")`,
    `${i4}keyAlias System.getenv("KEY_ALIAS")`,
    `${i4}keyPassword System.getenv("KEY_PASSWORD")`,
    `${i3}}`,
    `${i2}}`,
    `${i1}}`,
  ].join('\n');
}

function buildReleaseSigningAssignment(indent = '            ') {
  const i1 = indent;
  const i2 = indent + '    ';
  return [
    `${i1}if (signingConfigs.release.storeFile != null) {`,
    `${i2}signingConfig signingConfigs.release`,
    `${i1}}`,
  ].join('\n');
}

/**
 * Extract the `android { ... }` block from build.gradle for logging & verification.
 */
export function extractAndroidBlock(gradleSource) {
  const androidBlock = findBlockRange(gradleSource, 'android');
  if (!androidBlock) return null;
  return gradleSource.slice(androidBlock.lineStart, androidBlock.closeBraceIdx + 1);
}

/**
 * Validate that the patched build.gradle is structurally sound and signingConfig
 * lives exclusively inside `android -> buildTypes -> release`.
 */
export function validatePatchedGradle(gradleSource) {
  const balance = checkBraceBalance(gradleSource);
  if (!balance.balanced) {
    throw new Error(
      `Brace mismatch in android/app/build.gradle (finalDepth=${balance.finalDepth}, minDepth=${balance.minDepth}).`
    );
  }

  const androidBlock = findBlockRange(gradleSource, 'android');
  if (!androidBlock) {
    throw new Error('Could not find top-level android { ... } block.');
  }

  const signingConfigsBlock = findBlockRange(
    gradleSource,
    'signingConfigs',
    androidBlock.innerStart,
    androidBlock.innerEnd
  );
  if (!signingConfigsBlock) {
    throw new Error('Missing android -> signingConfigs { ... } block.');
  }

  const signingReleaseBlock = findBlockRange(
    gradleSource,
    'release',
    signingConfigsBlock.innerStart,
    signingConfigsBlock.innerEnd
  );
  if (!signingReleaseBlock) {
    throw new Error('Missing android -> signingConfigs -> release { ... } block.');
  }

  const signingReleaseBody = gradleSource.slice(
    signingReleaseBlock.innerStart,
    signingReleaseBlock.innerEnd
  );
  if (/\bsigningConfig\b/.test(signingReleaseBody)) {
    throw new Error(
      'Invalid placement: signingConfig must NOT appear inside signingConfigs -> release.'
    );
  }

  const buildTypesBlock = findBlockRange(
    gradleSource,
    'buildTypes',
    androidBlock.innerStart,
    androidBlock.innerEnd
  );
  if (!buildTypesBlock) {
    throw new Error('Missing android -> buildTypes { ... } block.');
  }

  const buildReleaseBlock = findBlockRange(
    gradleSource,
    'release',
    buildTypesBlock.innerStart,
    buildTypesBlock.innerEnd
  );
  if (!buildReleaseBlock) {
    throw new Error('Missing android -> buildTypes -> release { ... } block.');
  }

  const matches = [...gradleSource.matchAll(/\bsigningConfig\s+signingConfigs\.release\b/g)];
  if (matches.length !== 1) {
    throw new Error(
      `Expected signingConfig signingConfigs.release exactly once, found ${matches.length}.`
    );
  }

  const matchIdx = matches[0].index ?? -1;
  if (matchIdx < buildReleaseBlock.innerStart || matchIdx > buildReleaseBlock.innerEnd) {
    throw new Error(
      'signingConfig signingConfigs.release is outside android -> buildTypes -> release.'
    );
  }

  return true;
}

/**
 * Pure, idempotent patcher for android/app/build.gradle using brace-aware block parsing.
 */
export function patchBuildGradle(rawGradle, { versionCode = 1, versionName = '1.0.0' } = {}) {
  let gradle = rawGradle;

  // 1. Update versionCode & versionName inside android -> defaultConfig (or android)
  const androidInitial = findBlockRange(gradle, 'android');
  if (!androidInitial) {
    throw new Error('android { ... } block not found in build.gradle');
  }

  const defaultConfig = findBlockRange(
    gradle,
    'defaultConfig',
    androidInitial.innerStart,
    androidInitial.innerEnd
  );
  const versionScopeStart = defaultConfig ? defaultConfig.innerStart : androidInitial.innerStart;
  const versionScopeEnd = defaultConfig ? defaultConfig.innerEnd : androidInitial.innerEnd;

  const beforeVersionScope = gradle.slice(0, versionScopeStart);
  let versionScopeBody = gradle.slice(versionScopeStart, versionScopeEnd);
  const afterVersionScope = gradle.slice(versionScopeEnd);

  versionScopeBody = versionScopeBody
    .replace(/(\bversionCode\s*=?\s*)\d+/, `$1${versionCode}`)
    .replace(/(\bversionName\s*=?\s*)"[^"]*"/, `$1"${versionName}"`);

  gradle = beforeVersionScope + versionScopeBody + afterVersionScope;

  // 2. Insert or normalize android -> signingConfigs { release { ... } } BEFORE buildTypes {
  const androidForSigning = findBlockRange(gradle, 'android');
  const existingSigningConfigs = findBlockRange(
    gradle,
    'signingConfigs',
    androidForSigning.innerStart,
    androidForSigning.innerEnd
  );

  if (existingSigningConfigs) {
    const indent = existingSigningConfigs.indent || '    ';
    const canonicalBlock = buildCanonicalSigningConfigsBlock(indent);
    gradle =
      gradle.slice(0, existingSigningConfigs.lineStart) +
      canonicalBlock +
      gradle.slice(existingSigningConfigs.closeBraceIdx + 1);
  } else {
    const buildTypesBlock = findBlockRange(
      gradle,
      'buildTypes',
      androidForSigning.innerStart,
      androidForSigning.innerEnd
    );
    if (!buildTypesBlock) {
      throw new Error('buildTypes { ... } block not found inside android { ... }');
    }
    const indent = buildTypesBlock.indent || '    ';
    const canonicalBlock = buildCanonicalSigningConfigsBlock(indent);
    gradle =
      gradle.slice(0, buildTypesBlock.lineStart) +
      canonicalBlock +
      '\n\n' +
      gradle.slice(buildTypesBlock.lineStart);
  }

  // 3. Insert guarded `signingConfig signingConfigs.release` strictly inside buildTypes -> release
  const androidForBuildTypes = findBlockRange(gradle, 'android');
  const buildTypesBlock = findBlockRange(
    gradle,
    'buildTypes',
    androidForBuildTypes.innerStart,
    androidForBuildTypes.innerEnd
  );
  if (!buildTypesBlock) {
    throw new Error('buildTypes { ... } block not found inside android { ... }');
  }

  const releaseBlock = findBlockRange(
    gradle,
    'release',
    buildTypesBlock.innerStart,
    buildTypesBlock.innerEnd
  );
  if (!releaseBlock) {
    throw new Error('release { ... } block not found inside android -> buildTypes');
  }

  const releaseBody = gradle.slice(releaseBlock.innerStart, releaseBlock.innerEnd);
  const childIndent = `${releaseBlock.indent || '        '}    `;
  const assignmentBlock = buildReleaseSigningAssignment(childIndent);

  const hasAssignment = /\bsigningConfig\s+signingConfigs\.release\b/.test(releaseBody);
  const hasGuard = /signingConfigs\.release\.storeFile\s*!=\s*null/.test(releaseBody);

  if (!hasAssignment) {
    gradle =
      gradle.slice(0, releaseBlock.innerStart) +
      '\n' +
      assignmentBlock +
      gradle.slice(releaseBlock.innerStart);
  } else if (!hasGuard) {
    // Upgrade legacy unguarded single line inside buildTypes -> release
    const upgradedBody = releaseBody.replace(
      /^[ \t]*signingConfig\s+signingConfigs\.release[ \t]*$/m,
      assignmentBlock
    );
    gradle =
      gradle.slice(0, releaseBlock.innerStart) +
      upgradedBody +
      gradle.slice(releaseBlock.innerEnd);
  }

  // 4. Verify invariants before returning
  validatePatchedGradle(gradle);

  return gradle;
}

function runSelfTest() {
  const sampleGradle = `apply plugin: 'com.android.application'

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
`;

  const once = patchBuildGradle(sampleGradle, { versionCode: 42, versionName: '1.2.0' });
  const twice = patchBuildGradle(once, { versionCode: 42, versionName: '1.2.0' });

  if (once !== twice) {
    throw new Error('patchBuildGradle is not idempotent on repeated execution!');
  }
  validatePatchedGradle(twice);

  console.log('Self-test passed: brace balance valid, idempotent, signingConfig strictly inside buildTypes -> release.');
}

function main() {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
    return;
  }

  const gradlePath = path.resolve('android/app/build.gradle');
  const versionCode = Number(process.env.ANDROID_VERSION_CODE || 1);
  const versionName = process.env.ANDROID_VERSION_NAME || '1.0.0';

  if (!fs.existsSync(gradlePath)) {
    console.error('android/app/build.gradle not found. Run "npx cap add android" first.');
    process.exit(1);
  }

  const rawGradle = fs.readFileSync(gradlePath, 'utf8');
  const patchedGradle = patchBuildGradle(rawGradle, { versionCode, versionName });
  fs.writeFileSync(gradlePath, patchedGradle, 'utf8');

  console.log(`Patched ${gradlePath} (versionCode=${versionCode}, versionName=${versionName})`);
  const androidPreview = extractAndroidBlock(patchedGradle);
  if (androidPreview) {
    console.log('--- Patched android { ... } block ---');
    console.log(androidPreview);
    console.log('--- End patched android { ... } block ---');
  }

  // Safe WebView cache check inside MainActivity.java (without altering permissions)
  const mainActivityDir = path.resolve('android/app/src/main/java/ru/yume/calligraphy');
  const mainActivityPath = path.join(mainActivityDir, 'MainActivity.java');
  if (fs.existsSync(mainActivityPath)) {
    let java = fs.readFileSync(mainActivityPath, 'utf8');
    if (!java.includes('clearCache')) {
      java = java.replace(
        'public class MainActivity extends BridgeActivity {}',
        `import android.os.Bundle;
import android.content.SharedPreferences;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SharedPreferences prefs = getSharedPreferences("yume_app_meta", MODE_PRIVATE);
        int lastVersion = prefs.getInt("last_version_code", -1);
        int currentVersion = ${versionCode};
        if (lastVersion != currentVersion) {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().clearCache(true);
            }
            prefs.edit().putInt("last_version_code", currentVersion).apply();
        }
    }
}`
      );
      fs.writeFileSync(mainActivityPath, java, 'utf8');
      console.log(`Patched ${mainActivityPath} for safe OTA cache reset`);
    }
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main();
}
