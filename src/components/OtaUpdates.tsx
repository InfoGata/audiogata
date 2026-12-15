import React from "react";
import { confirmBundle, syncOtaUpdates } from "@/lib/ota-update";
import { useAppSelector } from "@/store/hooks";

/**
 * Tells the updater this bundle booted, then applies the over-the-air update
 * preference. It runs in effects inside the app's error boundary and
 * PersistGate, so it only fires once the app has restored its state and
 * committed its first render. A bundle that fails before that point is never
 * confirmed, and the plugin rolls it back. Renders nothing, and does nothing
 * outside the native app.
 */
const OtaUpdates: React.FC = () => {
  const enabled = useAppSelector((state) => state.settings.otaUpdates === true);

  React.useEffect(() => {
    confirmBundle().catch((error: unknown) => {
      console.warn("[ota] could not confirm the bundle", error);
    });
  }, []);

  React.useEffect(() => {
    void syncOtaUpdates(enabled);
  }, [enabled]);

  return null;
};

export default OtaUpdates;
