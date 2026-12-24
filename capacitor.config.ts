const config = {
  appId: 'ru.yume.calligraphy',
  appName: 'Мечта и тушь',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'native' as const,
      style: 'LIGHT' as const,
      hidden: false,
    },
  },
};

export default config;
