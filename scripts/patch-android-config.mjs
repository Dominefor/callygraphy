import fs from 'node:fs';
import path from 'node:path';

const gradlePath = path.resolve('android/app/build.gradle');
const versionCode = Number(process.env.ANDROID_VERSION_CODE || 1);
const versionName = process.env.ANDROID_VERSION_NAME || '1.0.0';

if (!fs.existsSync(gradlePath)) {
  console.error('android/app/build.gradle not found. Run "npx cap add android" first.');
  process.exit(1);
}

let gradle = fs.readFileSync(gradlePath, 'utf8');

gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

if (!gradle.includes('signingConfigs {')) {
  const signingBlock = `
    signingConfigs {
        release {
            def ksFile = System.getenv("KEYSTORE_FILE")
            if (ksFile != null && file(ksFile).exists()) {
                storeFile file(ksFile)
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
    }
`;
  gradle = gradle.replace('buildTypes {', `${signingBlock}\n    buildTypes {`);
  gradle = gradle.replace(
    /release\s*\{/,
    `release {\n            signingConfig signingConfigs.release`
  );
}

fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log(`Patched ${gradlePath} (versionCode=${versionCode}, versionName=${versionName})`);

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
