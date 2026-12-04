import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.smartlab.v2',
  appName: 'SmartLab Central',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
  },
};

export default config;
