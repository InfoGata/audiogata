import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  PROVIDERS,
  isNativeSearchEnabled,
  supportsNativeSearch,
} from "@/lib/chat/config";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  ChatProviderKind,
  setChatApiKey,
  setChatBaseUrl,
  setChatModel,
  setChatNativeSearch,
  setChatProvider,
} from "@/store/reducers/settingsReducer";
import React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const ChatSetting: React.FC = () => {
  const dispatch = useAppDispatch();
  const chat = useAppSelector((state) => state.settings.chat);
  const { t } = useTranslation(["common", "settings"]);

  const provider: ChatProviderKind = chat?.provider ?? "anthropic";
  const info = PROVIDERS[provider];
  const [apiKey, setApiKey] = React.useState(chat?.apiKeys[provider] ?? "");
  const [model, setModel] = React.useState(chat?.model ?? "");
  const [baseUrl, setBaseUrl] = React.useState(chat?.baseUrl ?? "");
  const [useNativeSearch, setUseNativeSearch] = React.useState(
    isNativeSearchEnabled({ provider, nativeSearch: chat?.nativeSearch })
  );

  // The fields belong to whichever provider is selected.
  React.useEffect(() => {
    setApiKey(chat?.apiKeys[provider] ?? "");
    setModel(chat?.model ?? "");
    setUseNativeSearch(
      isNativeSearchEnabled({ provider, nativeSearch: chat?.nativeSearch })
    );
    // Only when the provider changes; typing shouldn't be overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const canSearchNatively = supportsNativeSearch({
    provider,
    model: model || undefined,
  });

  const onProviderChange = (value: string) => {
    dispatch(setChatProvider(value as ChatProviderKind));
  };

  const onSave = (e: React.FormEvent) => {
    e.preventDefault();
    dispatch(setChatApiKey({ provider, apiKey: apiKey.trim() }));
    dispatch(setChatModel(model.trim()));
    dispatch(setChatBaseUrl(baseUrl.trim()));
    // Only a switch the user could see is a choice.
    if (canSearchNatively) {
      dispatch(setChatNativeSearch({ provider, enabled: useNativeSearch }));
    }
    toast.success(t("settings:chatSaved"));
  };

  const onClearKey = () => {
    setApiKey("");
    dispatch(setChatApiKey({ provider, apiKey: undefined }));
  };

  return (
    <form className="flex w-full max-w-md flex-col gap-3" onSubmit={onSave}>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t("settings:chatTitle")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("settings:chatDescription")}
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="chat-provider">{t("settings:chatProvider")}</Label>
        <Select value={provider} onValueChange={onProviderChange}>
          <SelectTrigger id="chat-provider">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(PROVIDERS).map(([kind, p]) => (
              <SelectItem key={kind} value={kind}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {provider === "openai-compatible" && (
        <div className="grid gap-2">
          <Label htmlFor="chat-base-url">{t("settings:chatBaseUrl")}</Label>
          <Input
            id="chat-base-url"
            placeholder="https://openrouter.ai/api/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("settings:chatBaseUrlHint")}
          </p>
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor="chat-api-key">
          {info.needsApiKey
            ? t("settings:chatApiKey")
            : t("settings:chatApiKeyOptional")}
        </Label>
        <div className="flex gap-2">
          <Input
            id="chat-api-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <Button type="button" variant="outline" onClick={onClearKey}>
            {t("settings:clear")}
          </Button>
        </div>
        {info.keyUrl && (
          <a
            className="text-xs underline text-muted-foreground"
            href={info.keyUrl}
            target="_blank"
            rel="noreferrer"
          >
            {t("settings:chatGetKey")}
          </a>
        )}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="chat-model">{t("settings:chatModel")}</Label>
        <Input
          id="chat-model"
          placeholder={
            info.defaultModel
              ? t("settings:chatModelDefault", { model: info.defaultModel })
              : t("settings:chatModelRequired")
          }
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
      </div>
      {canSearchNatively && (
        <div className="grid gap-2">
          <div className="flex items-center space-x-2">
            <Switch
              id="chat-native-search"
              checked={useNativeSearch}
              onCheckedChange={setUseNativeSearch}
            />
            <Label htmlFor="chat-native-search" className="font-normal">
              {t("settings:chatUseNativeSearch", { provider: info.label })}
            </Label>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("settings:chatSearchHint")}
          </p>
        </div>
      )}
      <div>
        <Button type="submit">{t("common:save")}</Button>
      </div>
    </form>
  );
};

export default ChatSetting;
