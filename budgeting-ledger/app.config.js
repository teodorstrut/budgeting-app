/**
 * Dynamic Expo configuration: the whole app config, plus the small config plugins below that write
 * Android files at build time. The app needs no secrets and no environment variables.
 */

const { withDangerousMod, withAndroidManifest } = require('expo/config-plugins');
const path = require('path');
const fs = require('fs');

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CONFIG_DIR = path.join(__dirname, 'config', 'android');

const readConfigXml = (filename) =>
  fs.readFileSync(path.join(CONFIG_DIR, filename), 'utf8');

const writeToResXml = (cfg, filename) => {
  const xmlDir = path.join(cfg.modRequest.projectRoot, 'android', 'app', 'src', 'main', 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  fs.writeFileSync(path.join(xmlDir, filename), readConfigXml(filename));
  return cfg;
};

// ─── Config plugins ───────────────────────────────────────────────────────────

/**
 * Writes res/xml/secure_store_backup_rules.xml (Android 6–11) and
 * res/xml/secure_store_data_extraction_rules.xml (Android 12+).
 *
 * expo-secure-store's plugin sets the manifest attributes pointing to these
 * files but never writes them — that is left to the developer.
 */
const withBackupRules = (config) =>
  withDangerousMod(config, [
    'android',
    (cfg) => {
      writeToResXml(cfg, 'secure_store_backup_rules.xml');
      writeToResXml(cfg, 'secure_store_data_extraction_rules.xml');
      return cfg;
    },
  ]);

/**
 * Writes res/xml/network_security_config.xml and wires it into the manifest.
 * Blocks HTTP traffic and restricts TLS trust to the system CA bundle only.
 */
const withNetworkSecurityConfig = (config) => {
  config = withDangerousMod(config, [
    'android',
    (cfg) => {
      writeToResXml(cfg, 'network_security_config.xml');
      return cfg;
    },
  ]);

  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    }
    return cfg;
  });

  return config;
};

// ─── Export ───────────────────────────────────────────────────────────────────

module.exports = {
  expo: {
    name: 'budgeting-ledger',
    slug: 'budgeting-ledger',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: 'budgetingledger',
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
    },
    android: {
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
      package: 'com.teodorstrut.budgetingledger',
      // Invites open the app directly once https://teodorstrut.github.io/.well-known/assetlinks.json names it.
      // Until then Android opens the web page, which has a button (docs/v2/tech/phase-4-membership.md 3.1).
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host: 'teodorstrut.github.io', pathPrefix: '/budgeting-app/join' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      'expo-router',
      '@react-native-community/datetimepicker',
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#ffffff',
          dark: { backgroundColor: '#000000' },
        },
      ],
      ['expo-sqlite', { useSQLCipher: true }],
      'expo-secure-store',
      withBackupRules,
      withNetworkSecurityConfig,
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      router: {},
      eas: {
        projectId: '14b1caf5-ca53-45ee-b51f-dbe0bc6b89e6',
      },
    },
  },
};
