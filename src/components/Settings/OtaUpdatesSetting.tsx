import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setOtaUpdates } from "@/store/reducers/settingsReducer";
import { Capacitor } from "@capacitor/core";
import React from "react";
import { useTranslation } from "react-i18next";

/** Off until turned on. See lib/ota-update. */
const OtaUpdatesSetting: React.FC = () => {
  const { t } = useTranslation("settings");
  const dispatch = useAppDispatch();
  const otaUpdates = useAppSelector((state) => state.settings.otaUpdates);

  // The website and the desktop app don't update this way.
  if (!Capacitor.isNativePlatform()) return null;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center space-x-2">
        <Switch
          id="ota-updates"
          checked={otaUpdates === true}
          onCheckedChange={(checked) => dispatch(setOtaUpdates(checked))}
        />
        <Label htmlFor="ota-updates">{t("otaUpdates")}</Label>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("otaUpdatesDescription")}
      </p>
    </div>
  );
};

export default OtaUpdatesSetting;
