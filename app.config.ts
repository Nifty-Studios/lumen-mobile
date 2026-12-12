// Extends app.json for the two ways Lumen reaches phones:
//
// - "direct" (default): the APK on Lumen's download page. It updates itself (src/lib/updates.ts),
//   which needs REQUEST_INSTALL_PACKAGES.
// - "store": Google Play and the App Store. The store does the updating, and Google Play doesn't
//   allow an app to install its own updates, so the updater is off and the permission is removed.
//
// Pick it with LUMEN_DISTRIBUTION=store when building (eas.json sets it per profile). iOS is
// always a store build.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ConfigContext, ExpoConfig } from "expo/config";

// Firebase for push (lib/push.ts): a google-services.json from the Firebase console, given as
// GOOGLE_SERVICES_JSON (an EAS file variable), or kept beside this file or in C:\Lumen\stored.
// Without it the app builds as before, with no push.
const googleServices = [process.env.GOOGLE_SERVICES_JSON, join(__dirname, "google-services.json"), join(__dirname, "..", "stored", "google-services.json")].find(
  (p): p is string => !!p && existsSync(p),
);

export default ({ config }: ConfigContext): ExpoConfig => {
  const store = process.env.LUMEN_DISTRIBUTION === "store";
  const INSTALL = "android.permission.REQUEST_INSTALL_PACKAGES";
  return {
    ...(config as ExpoConfig),
    android: {
      ...config.android,
      permissions: (config.android?.permissions ?? []).filter((p) => !(store && p === INSTALL)),
      ...(store ? { blockedPermissions: [INSTALL] } : {}),
      ...(googleServices ? { googleServicesFile: googleServices } : {}),
    },
    extra: { ...config.extra, distribution: store ? "store" : "direct", push: !!googleServices },
  };
};
