"use client";

import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  imagePlacement,
  timelineDuration,
  type EditorTimeline,
  type ImageClip,
} from "@/lib/videos/edits";
import type { TimelineHandle } from "./video-timeline";
import { PlacementDisclosure, PlacementSliders, usePlacementExpansion } from "./placement-controls";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function ImageTrackControls({
  timeline,
  onChange,
  aRollDuration,
  selectedClipId,
  onSelectClip,
  disabled,
  handleRef,
}: {
  timeline: EditorTimeline;
  onChange: (next: EditorTimeline, selected?: { kind: "image"; id: string }) => void;
  aRollDuration: number;
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  disabled: boolean;
  handleRef: React.RefObject<TimelineHandle | null>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ownedUrlsRef = useRef(new Set<string>());
  const images = timeline.images ?? [];
  const { isOpen: isPlacementOpen, toggle: togglePlacement } = usePlacementExpansion(
    selectedClipId,
    images.map((clip) => clip.id),
  );

  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  function updateClip(id: string, update: (clip: ImageClip) => ImageClip) {
    onChange(
      {
        ...timeline,
        images: images.map((clip) => (clip.id === id ? update(clip) : clip)),
      },
      { kind: "image", id },
    );
  }

  function removeClip(id: string) {
    const clip = images.find((item) => item.id === id);
    if (clip && ownedUrlsRef.current.has(clip.previewUrl)) {
      URL.revokeObjectURL(clip.previewUrl);
      ownedUrlsRef.current.delete(clip.previewUrl);
    }
    onChange({
      ...timeline,
      images: images.filter((item) => item.id !== id),
    });
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled) return;
    setError(null);
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError(
        `That image is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_IMAGE_BYTES)}.`,
      );
      return;
    }
    const totalDuration = timelineDuration(timeline, aRollDuration);
    const playhead = handleRef.current?.playhead ?? 0;
    if (playhead >= totalDuration) {
      setError(
        "The playhead is past the A-roll trim end. Extend the trim or move the playhead before adding an image.",
      );
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    ownedUrlsRef.current.add(previewUrl);
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `image-${Date.now()}`;
    const clip: ImageClip = {
      id,
      file,
      previewUrl,
      startSec: playhead,
      durationSec: Math.min(3, totalDuration - playhead),
      role: "overlay",
      // Default new overlays to a centered picture-in-picture box, like B-roll.
      x: 0.5,
      y: 0.5,
      width: 0.4,
      height: 0.4,
    };
    onChange({ ...timeline, images: [...images, clip] }, { kind: "image", id });
  }

  return (
    <section aria-label="Image controls" className="space-y-3 pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ImagePlus className="size-4 text-track-image-accent" aria-hidden="true" />
          Images
        </h3>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={handleFile}
          disabled={disabled}
          aria-label="Choose image"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <Plus aria-hidden="true" />
          Add image
        </Button>
      </div>
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {images.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">
          Add a still overlay or full-frame background at the playhead.
        </p>
      ) : (
        <ul className="space-y-2">
          {images.map((clip) => {
            const selected = selectedClipId === clip.id;
            const placementOpen = isPlacementOpen(clip.id);
            const placement = imagePlacement(clip);
            const setPlacement = (patch: Partial<ImageClip>) =>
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
                    aria-label={`Delete image ${clip.file.name}`}
                    disabled={disabled}
                    onClick={() => removeClip(clip.id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs font-medium">
                    Start (s)
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={clip.startSec}
                      disabled={disabled}
                      aria-label={`Image start for ${clip.file.name}`}
                      onChange={(event) =>
                        updateClip(clip.id, (current) => ({
                          ...current,
                          startSec: Math.max(0, Number(event.target.value) || 0),
                        }))
                      }
                      className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-medium">
                    Duration (s)
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      value={clip.durationSec}
                      disabled={disabled}
                      aria-label={`Image duration for ${clip.file.name}`}
                      onChange={(event) =>
                        updateClip(clip.id, (current) => ({
                          ...current,
                          durationSec: Math.max(0.1, Number(event.target.value) || 0.1),
                        }))
                      }
                      className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    />
                  </label>
                </div>
                <label className="mt-2 block space-y-1 text-xs font-medium">
                  Role
                  <select
                    value={clip.role}
                    disabled={disabled}
                    aria-label={`Image role for ${clip.file.name}`}
                    onChange={(event) =>
                      updateClip(clip.id, (current) => ({
                        ...current,
                        role: event.target.value === "background" ? "background" : "overlay",
                      }))
                    }
                    className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <option value="overlay">Overlay</option>
                    <option value="background">Background</option>
                  </select>
                </label>
                {clip.role === "overlay" ? (
                  <PlacementDisclosure
                    open={placementOpen}
                    onToggle={() => togglePlacement(clip.id)}
                    disabled={disabled}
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
                      kindLabel="Image"
                      fileName={clip.file.name}
                    />
                  </PlacementDisclosure>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
