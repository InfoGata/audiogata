import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Link } from "@tanstack/react-router";
import {
  AlertCircleIcon,
  CheckIcon,
  ListMusicIcon,
  Loader2Icon,
  SquarePenIcon,
} from "lucide-react";
import React from "react";
import { useTranslation } from "react-i18next";
import ChatMarkdown from "../components/ChatMarkdown";
import type { ChatItem } from "../contexts/ChatContext";
import usePlugins from "../hooks/usePlugins";
import { useChat } from "../hooks/useChat";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { setChatOpen } from "../store/reducers/uiReducer";

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

const field = <T,>(value: unknown, key: string): T | undefined =>
  value && typeof value === "object"
    ? ((value as Record<string, unknown>)[key] as T | undefined)
    : undefined;

const isNarrowScreen = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(max-width: 767px)").matches;

const useToolLabel = (item: ToolItem): string => {
  const { t } = useTranslation("chat");
  const { input, output } = item;
  const query = field<string>(input, "query");
  const plugin = field<string>(output, "plugin");
  switch (item.toolName) {
    case "list_sources":
      return t("listingSources");
    case "search_tracks":
      return output && plugin
        ? t("searchedTracks", { query, plugin })
        : t("searchingTracks", { query });
    case "find_tracks": {
      const requested = field<unknown[]>(input, "tracks")?.length ?? 0;
      const found = field<unknown[]>(output, "found");
      return found && plugin
        ? t("foundTracks", { found: found.length, count: requested, plugin })
        : t("findingTracks", { count: requested });
    }
    case "list_playlists":
      return t("listingPlaylists");
    case "create_playlist": {
      const name = field<string>(input, "name") ?? "";
      const count = field<number>(output, "trackCount");
      return count !== undefined
        ? t("createdPlaylist", { name, count })
        : t("creatingPlaylist", { name });
    }
    case "add_to_playlist": {
      const name = field<string>(output, "name");
      const added = field<number>(output, "added");
      return added !== undefined && name
        ? t("addedToPlaylist", { name, count: added })
        : t("addingToPlaylist");
    }
    case "play_tracks": {
      const count = field<string[]>(input, "trackRefs")?.length ?? 0;
      return field<string>(input, "mode") === "queue"
        ? t("queueingTracks", { count })
        : t("playingTracks", { count });
    }
    case "get_now_playing":
      return t("checkingNowPlaying");
    case "web_search":
    case "google_search":
      return query ? t("searchingWeb", { query }) : t("searchingWebGeneric");
    default:
      return item.toolName;
  }
};

/** A link to the playlist a tool created or added to. */
const PlaylistLink: React.FC<{ item: ToolItem }> = ({ item }) => {
  const { t } = useTranslation("chat");
  const dispatch = useAppDispatch();
  const playlistId = field<string>(item.output, "playlistId");
  if (!playlistId || item.status !== "done") return null;
  return (
    <Link
      to="/playlists/$playlistId"
      params={{ playlistId }}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-1")}
      onClick={() => {
        if (isNarrowScreen()) dispatch(setChatOpen(false));
      }}
    >
      <ListMusicIcon />
      {t("openPlaylist")}
    </Link>
  );
};

const ToolRow: React.FC<{ item: ToolItem }> = ({ item }) => {
  const label = useToolLabel(item);
  const { t } = useTranslation("chat");
  const notFound =
    item.toolName === "find_tracks"
      ? field<string[]>(item.output, "notFound")
      : undefined;
  return (
    <div className="text-xs text-muted-foreground">
      <div className="flex items-center gap-1">
        {item.status === "running" ? (
          <Loader2Icon className="size-3 animate-spin" />
        ) : item.status === "error" ? (
          <AlertCircleIcon className="size-3" aria-label={t("toolFailed")} />
        ) : (
          <CheckIcon className="size-3" />
        )}
        <span>{label}</span>
      </div>
      {notFound?.length ? (
        <div className="ml-4">
          {t("notFound", { tracks: notFound.join(", ") })}
        </div>
      ) : null}
      <PlaylistLink item={item} />
    </div>
  );
};

const ErrorRow: React.FC<{
  item: Extract<ChatItem, { kind: "error" }>;
  provider: string;
}> = ({ item, provider }) => {
  const { t } = useTranslation("chat");
  const text = {
    auth: t("errorAuth", { provider }),
    rateLimit: t("errorRateLimit", { provider }),
    network: t("errorNetwork", { provider }),
    noTools: t("errorNoTools"),
    unknown: t("errorUnknown", { detail: item.detail ?? "" }),
  }[item.error];
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive p-2 text-sm text-destructive"
    >
      {text}
      {item.error === "rateLimit" && item.webSearch ? (
        <div className="mt-1">{t("errorSearchQuota", { provider })}</div>
      ) : null}
      {item.error === "rateLimit" && item.detail ? (
        <div className="mt-1 text-xs opacity-80">{item.detail}</div>
      ) : null}
    </div>
  );
};

const SHOW_SECONDS_AFTER = 5;

/** Shown while the model has nothing to show yet; the count proves it's alive. */
const WaitingRow: React.FC = () => {
  const { t } = useTranslation("chat");
  const [seconds, setSeconds] = React.useState(0);

  React.useEffect(() => {
    const start = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-4 animate-spin" />
      <span role="status">{t("thinking")}</span>
      {seconds >= SHOW_SECONDS_AFTER ? (
        // Outside the status, so a screen reader doesn't read every second.
        <span aria-hidden="true">{t("seconds", { seconds })}</span>
      ) : null}
    </div>
  );
};

const ChatMessages: React.FC = () => {
  const { items, model, waiting } = useChat();
  const { t } = useTranslation("chat");
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [items, waiting]);

  if (!items.length) {
    return <p className="text-sm text-muted-foreground">{t("intro")}</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => {
        switch (item.kind) {
          case "user":
            return (
              <div
                key={item.id}
                className="self-end max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground whitespace-pre-wrap"
              >
                {item.text}
              </div>
            );
          case "assistant":
            return (
              <ChatMarkdown
                key={item.id}
                text={item.text}
                className="max-w-[95%] text-sm break-words"
              />
            );
          case "tool":
            return <ToolRow key={item.id} item={item} />;
          case "error":
            return (
              <ErrorRow
                key={item.id}
                item={item}
                provider={model?.providerLabel ?? ""}
              />
            );
        }
      })}
      {waiting && <WaitingRow />}
      <div ref={endRef} />
    </div>
  );
};

const ChatInput: React.FC = () => {
  const { send, stop, status } = useChat();
  const { pluginsLoaded } = usePlugins();
  const { t } = useTranslation("chat");
  const [text, setText] = React.useState("");
  const streaming = status === "streaming";

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void send(text);
    setText("");
  };

  return (
    <form className="flex gap-2" onSubmit={onSubmit}>
      <Input
        aria-label={t("placeholder")}
        placeholder={pluginsLoaded ? t("placeholder") : t("loadingPlugins")}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {streaming ? (
        <Button type="button" variant="outline" onClick={stop}>
          {t("stop")}
        </Button>
      ) : (
        <Button
          type="submit"
          disabled={!pluginsLoaded || !text.trim()}
        >
          {t("send")}
        </Button>
      )}
    </form>
  );
};

const ChatMenu: React.FC = () => {
  const chatOpen = useAppSelector((state) => state.ui.chatOpen);
  const dispatch = useAppDispatch();
  const { reset, model, configProblem, items, status } = useChat();
  const { t } = useTranslation("chat");

  // Nothing opens the panel until the assistant is set up (see ChatButton).
  if (configProblem) return null;

  return (
    <Sheet open={chatOpen} onOpenChange={(open) => dispatch(setChatOpen(open))}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-3 sm:max-w-md pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        <SheetHeader className="pr-8">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle>{t("title")}</SheetTitle>
            {items.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                onClick={reset}
                disabled={status === "streaming"}
                aria-label={t("newChat")}
                title={t("newChat")}
              >
                <SquarePenIcon />
              </Button>
            )}
          </div>
          <SheetDescription className={cn(!model && "sr-only")}>
            {model ? `${model.providerLabel} · ${model.modelId}` : t("title")}
          </SheetDescription>
        </SheetHeader>
        <div className="grow overflow-y-auto">
          <ChatMessages />
        </div>
        <ChatInput />
      </SheetContent>
    </Sheet>
  );
};

export default ChatMenu;
