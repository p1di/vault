import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "win.dubstep.vault",
  appName: "Vault",
  webDir: "dist",
  backgroundColor: "#181818",
  server: {
    androidScheme: "http",
    cleartext: true,
  },
  android: {
    backgroundColor: "#181818",
    allowMixedContent: true,
    webContentsDebuggingEnabled: true,
  },
};

export default config;
