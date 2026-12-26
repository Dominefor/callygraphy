const config = {
  appId: 'ru.yume.calligraphy',
  appName: 'Мечта и тушь',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FFFFFF',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'native' as const,
      style: 'LIGHT' as const,
      hidden: false,
      initialViewportFitValueHint: 'cover' as const,
    },
  },
};

export default config;
