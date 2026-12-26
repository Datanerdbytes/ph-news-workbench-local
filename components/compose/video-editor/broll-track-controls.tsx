"use client";

import { Film, Plus, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { MAX_BROWSER_AUDIO_STRIP_BYTES } from "@/lib/reels/limits";
import {
  timelineDuration,
  bRollPlacement,
  type BRollClip,
  type EditorTimeline,
} from "@/lib/videos/edits";
import type { TimelineHandle } from "./video-timeline";
import { PlacementDisclosure, PlacementSliders, usePlacementExpansion } from "./placement-controls";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function BRollTrackControls({
  timeline,
  onChange,
  aRollDuration,
  selectedClipId,
  onSelectClip,
  disabled,
  handleRef,
}: {
  timeline: EditorTimeline;
  onChange: (next: EditorTimeline, selected?: { kind: "bRoll"; id: string }) => void;
  aRollDuration: number;
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  disabled: boolean;
  handleRef: React.RefObject<TimelineHandle | null>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { isOpen: isPlacementOpen, toggle: togglePlacement } = usePlacementExpansion(
    selectedClipId,
    timeline.bRoll.map((clip) => clip.id),
  );
  // Track only object URLs created by this component so removing/unmounting
  // revokes exactly the URLs the editor owns, not ones owned by a caller.
  const ownedUrlsRef = useRef(new Set<string>());

  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  function updateClip(id: string, update: (clip: BRollClip) => BRollClip) {
    onChange(
      {
        ...timeline,
        bRoll: timeline.bRoll.map((clip) => (clip.id === id ? update(clip) : clip)),
      },
      { kind: "bRoll", id },
    );
  }

  function removeClip(id: string) {
    const clip = timeline.bRoll.find((item) => item.id === id);
    if (clip && ownedUrlsRef.current.has(clip.previewUrl)) {
      URL.revokeObjectURL(clip.previewUrl);
      ownedUrlsRef.current.delete(clip.previewUrl);
    }
    onChange({ ...timeline, bRoll: timeline.bRoll.filter((item) => item.id !== id) });
  }

  function moveClip(id: string, direction: "up" | "down") {
    const index = timeline.bRoll.findIndex((item) => item.id === id);
    if (index < 0) return;
    const target = direction === "up" ? index + 1 : index - 1;
    if (target < 0 || target >= timeline.bRoll.length) return;
    const next = [...timeline.bRoll];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange({ ...timeline, bRoll: next }, { kind: "bRoll", id });
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled) return;
    setError(null);
    if (!["video/mp4", "video/quicktime"].includes(file.type)) {
      setError("Choose an MP4 or QuickTime video.");
      return;
    }
    if (file.size > MAX_BROWSER_AUDIO_STRIP_BYTES) {
      setError(
        `That B-roll is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_BROWSER_AUDIO_STRIP_BYTES)}.`,
      );
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    ownedUrlsRef.current.add(previewUrl);
    const duration = await new Promise<number>((resolve) => {
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        const value = probe.duration;
        probe.src = "";
        resolve(Number.isFinite(value) && value > 0 ? value : 3);
      };
      probe.onerror = () => resolve(3);
      probe.src = previewUrl;
    });
    const totalDuration = timelineDuration(timeline, aRollDuration);
    const playhead = handleRef.current?.playhead ?? 0;
    if (playhead >= totalDuration) {
      URL.revokeObjectURL(previewUrl);
      ownedUrlsRef.current.delete(previewUrl);
      setError(
        "The playhead is past the A-roll trim end. Extend the trim or move the playhead before adding B-roll.",
      );
      return;
    }
    const clipDuration = Math.min(duration, totalDuration - playhead);
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `broll-${Date.now()}`;
    const clip: BRollClip = {
      id,
      file,
      previewUrl,
      sourceStartSec: 0,
      timelineStartSec: playhead,
      durationSec: clipDuration,
      // Default new overlays to a centered picture-in-picture box; users can
      // switch back to full-frame or drag/resize from the properties below.
      x: 0.5,
      y: 0.5,
      width: 0.4,
      height: 0.4,
    };
    onChange({ ...timeline, bRoll: [...timeline.bRoll, clip] }, { kind: "bRoll", id });
  }

  return (
    <section aria-label="B-roll controls" className="space-y-3 pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Film className="size-4 text-track-broll-accent" aria-hidden="true" />
          B-roll
        </h3>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime"
          className="sr-only"
          onChange={handleFile}
          disabled={disabled}
          aria-label="Choose B-roll video"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <Plus aria-hidden="true" />
          Add B-roll
        </Button>
      </div>
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {timeline.bRoll.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">
          Add a cutaway clip at the playhead, with its own audio and position.
        </p>
      ) : (
        <ul className="space-y-2">
          {timeline.bRoll.map((clip) => {
            const selected = selectedClipId === clip.id;
            const placementOpen = isPlacementOpen(clip.id);
            const placement = bRollPlacement(clip);
            const setPlacement = (patch: Partial<BRollClip>) =>
              updateClip(clip.id, (current) => ({ ...current, ...patch }));
            return (
              <li
                key={clip.id}
                className={`rounded-lg border p-3 transition-colors ${
                  selected ? "border-brand bg-brand/5" : "border-border bg-background"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectClip(clip.id)}
                    className="min-w-0 flex-1 truncate text-left text-xs font-semibold"
                  >
                    {clip.file.name}
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete B-roll ${clip.file.name}`}
                    disabled={disabled}
                    onClick={() => removeClip(clip.id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                <label className="mt-2 block space-y-1 text-xs font-medium">
                  <span className="flex justify-between gap-2">
                    Source start
                    <span className="font-mono text-[11px] font-normal tabular-nums text-muted-foreground">
                      {clip.sourceStartSec.toFixed(1)}s
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={clip.sourceStartSec}
                    disabled={disabled}
                    aria-label={`Source start for ${clip.file.name}`}
                    onChange={(event) =>
                      updateClip(clip.id, (current) => ({
                        ...current,
                        sourceStartSec: Math.max(0, Number(event.target.value) || 0),
                      }))
                    }
                    className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                </label>

                <label className="mt-2 flex min-h-9 cursor-pointer items-center justify-between gap-3 text-xs font-medium">
                  <span>Mute clip audio</span>
                  <input
                    type="checkbox"
                    checked={Boolean(clip.muted)}
                    disabled={disabled}
                    aria-label={`Mute ${clip.file.name} audio`}
                    onChange={(event) =>
                      updateClip(clip.id, (current) => ({
                        ...current,
                        muted: event.target.checked,
                      }))
                    }
                    className="size-4 accent-brand"
                  />
                </label>

                <PlacementDisclosure
                  open={placementOpen}
                  onToggle={() => togglePlacement(clip.id)}
                  disabled={disabled}
                  showMoveIcon
                  fullFrameAriaLabel={`Full frame ${clip.file.name}`}
                  onFullFrame={() =>
                    updateClip(clip.id, (current) => ({
                      ...current,
                      x: undefined,
                      y: undefined,
                      width: undefined,
                      height: undefined,
                    }))
                  }
                >
                  <PlacementSliders
                    placement={placement}
                    onPatch={setPlacement}
                    disabled={disabled}
                    kindLabel="B-roll"
                    fileName={clip.file.name}
                  />
                      <div className="flex items-center gap-1 pt-0.5">
                        <span className="mr-auto text-[11px] text-muted-foreground">Layer order</span>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          disabled={disabled}
                          aria-label={`Bring forward ${clip.file.name}`}
                          title="Bring forward"
                          onClick={() => moveClip(clip.id, "up")}
                        >
                          <ArrowUp aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          disabled={disabled}
                          aria-label={`Send backward ${clip.file.name}`}
                          title="Send backward"
                          onClick={() => moveClip(clip.id, "down")}
                        >
                          <ArrowDown aria-hidden="true" />
                        </Button>
                      </div>
                </PlacementDisclosure>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
