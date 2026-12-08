// Extends app.json for the two ways Lumen reaches phones:
//
// - "direct" (default): the APK on Lumen's download page. It updates itself (src/lib/updates.ts),
//   which needs REQUEST_INSTALL_PACKAGES.
// - "store": Google Play and the App Store. The store does the updating, and Google Play doesn't
//   allow an app to install its own updates, so the updater is off and the permission is removed.
//
// Pick it with LUMEN_DISTRIBUTION=store when building (eas.json sets it per profile). iOS is
// always a store build.

import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => {
  const store = process.env.LUMEN_DISTRIBUTION === "store";
  const INSTALL = "android.permission.REQUEST_INSTALL_PACKAGES";
  return {
    ...(config as ExpoConfig),
    android: {
      ...config.android,
      permissions: (config.android?.permissions ?? []).filter((p) => !(store && p === INSTALL)),
      ...(store ? { blockedPermissions: [INSTALL] } : {}),
    },
    extra: { ...config.extra, distribution: store ? "store" : "direct" },
  };
};
