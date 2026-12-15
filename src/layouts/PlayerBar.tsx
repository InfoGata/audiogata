import DOMPurify from "dompurify";
import React from "react";
import { useAppSelector } from "../store/hooks";
import Controls from "./Controls";
import PlayerThumbnail from "./PlayerThumbNail";
import Progress from "./Progress";
import TrackMenu from "@/components/TrackMenu";
import Volume from "./Volume";
import PlaybackRate from "./PlaybackRate";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { MdMoreVert } from "react-icons/md";
import { useTranslation } from "react-i18next";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

/**
 * The bar is fixed over the page, and its height depends on the screen: on a
 * phone it stacks the track and the controls. It publishes that height as
 * `--player-bar-height` (safe area included) so the root layout can leave
 * room for it below the last thing on every page.
 */
const usePublishHeight = (ref: React.RefObject<HTMLDivElement | null>) => {
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty(
        "--player-bar-height",
        `${element.getBoundingClientRect().height}px`
      );
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--player-bar-height");
    };
  }, [ref]);
};

const PlayerBar: React.FC = () => {
  const barRef = React.useRef<HTMLDivElement>(null);
  usePublishHeight(barRef);
  const currentTrack = useAppSelector((state) => state.track.currentTrack);
  const sanitizer = DOMPurify.sanitize;
  const { t } = useTranslation();

  const DesktopAdditionalControls = () => (
    <>
      <PlaybackRate />
      <Volume />
    </>
  );

  const MobileAdditionalControls = () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
        >
          <MdMoreVert className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="h-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <SheetHeader>
          <SheetTitle>{t("controls")}</SheetTitle>
          <VisuallyHidden>
            <SheetDescription>
              {t("controls")}
            </SheetDescription>
          </VisuallyHidden>
        </SheetHeader>
        <div className="flex flex-col gap-6 py-6">
          <div className="flex items-center gap-4">
            <PlaybackRate mobile />
          </div>
          <div className="flex items-center gap-4">
            <Volume mobile />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );

  return (
    <div
      ref={barRef}
      className="fixed bottom-0 left-0 w-full bg-background border-t z-40 flex flex-col pb-[env(safe-area-inset-bottom)]"
    >
      {/* Progress bar at the very top */}
      <div className="w-full px-2">
        <Progress />
      </div>
      
      {/* Main player controls */}
      <div className="flex flex-col sm:grid sm:grid-cols-12 items-center px-4 py-2 sm:h-20 gap-y-2 sm:gap-y-0">
        {/* Left section - Now playing */}
        <div className="w-full sm:w-auto sm:col-span-3 flex items-center gap-x-3 min-w-0 order-1 sm:order-0">
          <div className="shrink-0">
            <PlayerThumbnail />
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-sm font-medium truncate"
              title={currentTrack?.name}
              dangerouslySetInnerHTML={{
                __html: sanitizer(currentTrack?.name || ""),
              }}
            />
            {currentTrack?.artistName && (
              <p
                className="text-xs text-muted-foreground truncate"
                title={currentTrack.artistName}
                dangerouslySetInnerHTML={{
                  __html: sanitizer(currentTrack.artistName),
                }}
              />
            )}
          </div>
          {currentTrack && (
            <div className="shrink-0">
              <TrackMenu track={currentTrack} noQueueItem={true} />
            </div>
          )}
        </div>

        {/* Center section - Controls */}
        <div className="w-full sm:w-auto sm:col-span-6 flex flex-col items-center justify-center order-2 sm:order-0">
          <div className="flex items-center gap-x-2">
            <Controls />
            <div className="sm:hidden">
              <MobileAdditionalControls />
            </div>
          </div>
        </div>

        {/* Right section - Volume & additional controls (desktop only) */}
        <div className="hidden sm:flex sm:w-auto sm:col-span-3 items-center justify-end gap-x-2">
          <DesktopAdditionalControls />
        </div>
      </div>
    </div>
  );
};

export default PlayerBar;
