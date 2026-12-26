"use client";

import { Plus, Trash2, Type, ArrowUp, ArrowDown, AlignLeft, AlignCenter, AlignRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { timelineDuration, type EditorTimeline, type TextOverlay } from "@/lib/videos/edits";
import type { TimelineHandle } from "./video-timeline";

const FONT_FAMILIES = [
  { id: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", label: "System" },
  { id: "Georgia, 'Times New Roman', serif", label: "Serif" },
  { id: "'Courier New', monospace", label: "Mono" },
  { id: "'Arial Black', sans-serif", label: "Bold" },
] as const;

const FONT_MIN = 0.02;
const FONT_MAX = 0.15;

export function TextOverlayControls({
  timeline,
  onChange,
  aRollDuration,
  maxDuration,
  selectedTextId,
  onSelectText,
  disabled,
  handleRef,
}: {
  timeline: EditorTimeline;
  onChange: (next: EditorTimeline, selected?: { kind: "text"; id: string }) => void;
  aRollDuration: number;
  /** Upper bound for End (seconds); falls back to aRollDuration when omitted. */
  maxDuration?: number;
  selectedTextId: string | null;
  onSelectText: (id: string | null) => void;
  disabled: boolean;
  handleRef: React.RefObject<TimelineHandle | null>;
}) {
  const selected = timeline.texts.find((text) => text.id === selectedTextId) ?? null;
  const endBound = Math.max(aRollDuration, maxDuration ?? aRollDuration);

  function update(id: string, patch: Partial<TextOverlay>) {
    onChange(
      {
        ...timeline,
        texts: timeline.texts.map((text) => (text.id === id ? { ...text, ...patch } : text)),
      },
      { kind: "text", id },
    );
  }

  function addText() {
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `text-${Date.now()}`;
    const totalDuration = timelineDuration(timeline, aRollDuration);
    const start = Math.min(handleRef.current?.playhead ?? 0, Math.max(0, totalDuration - 0.1));
    const overlay: TextOverlay = {
      id,
      text: "Your text",
      startSec: start,
      endSec: Math.min(totalDuration, start + 3),
      x: 0.5,
      y: 0.8,
      fontScale: 0.05,
      color: "#ffffff",
    };
    onChange({ ...timeline, texts: [...timeline.texts, overlay] }, { kind: "text", id });
    onSelectText(id);
  }

  function remove(id: string) {
    onChange({ ...timeline, texts: timeline.texts.filter((text) => text.id !== id) });
    if (selectedTextId === id) onSelectText(null);
  }

  function move(id: string, direction: "up" | "down") {
    const index = timeline.texts.findIndex((text) => text.id === id);
    if (index < 0) return;
    const target = direction === "up" ? index + 1 : index - 1;
    if (target < 0 || target >= timeline.texts.length) return;
    const next = [...timeline.texts];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange({ ...timeline, texts: next }, { kind: "text", id });
  }

  return (
    <section aria-label="Text overlay controls" className="space-y-3 pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Type className="size-4 text-track-text-accent" aria-hidden="true" />
          Text overlays
        </h3>
        <Button type="button" variant="outline" size="sm" onClick={addText} disabled={disabled}>
          <Plus aria-hidden="true" />
          Add text
        </Button>
      </div>

      {timeline.texts.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Text overlay list">
          {timeline.texts.map((text) => {
            const active = text.id === selectedTextId;
            return (
              <Button
                key={text.id}
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={active}
                onClick={() => onSelectText(text.id)}
                className={cn(
                  "max-w-full",
                  active && "border-brand bg-brand/10 text-foreground hover:bg-brand/15",
                )}
              >
                <span className="truncate">{text.text || "Text"}</span>
              </Button>
            );
          })}
        </div>
      ) : null}

      {!selected ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">
          {timeline.texts.length === 0
            ? "Add a caption or lower third at the playhead, then drag it on the preview."
            : "Select a text overlay above to edit its content and timing."}
        </p>
      ) : (
        <div className="space-y-3 rounded-lg border border-border bg-background p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">Selected overlay</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={disabled}
              onClick={() => remove(selected.id)}
            >
              <Trash2 aria-hidden="true" />
              Delete text
            </Button>
          </div>
          <label className="block space-y-1 text-xs font-medium">
            Text content
            <textarea
              value={selected.text}
              rows={2}
              disabled={disabled}
              onChange={(event) => update(selected.id, { text: event.target.value })}
              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
          </label>

          <div className="grid grid-cols-2 items-end gap-3">
            <label className="block space-y-1 text-xs font-medium">
              <span className="flex justify-between gap-2">
                Font size
                <span className="font-mono text-[11px] font-normal tabular-nums text-muted-foreground">
                  {Math.round(selected.fontScale * 100)}%
                </span>
              </span>
              <span className="flex h-8 items-center">
                <input
                  type="range"
                  min={FONT_MIN}
                  max={FONT_MAX}
                  step={0.005}
                  value={selected.fontScale}
                  disabled={disabled}
                  aria-label="Font size"
                  onChange={(event) =>
                    update(selected.id, { fontScale: Number(event.target.value) })
                  }
                  className="h-1.5 w-full accent-brand"
                />
              </span>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              Font family
              <select
                value={selected.fontFamily ?? FONT_FAMILIES[0].id}
                disabled={disabled}
                aria-label="Font family"
                onChange={(event) => update(selected.id, { fontFamily: event.target.value })}
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {FONT_FAMILIES.map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs font-medium">
              Text color
              <input
                type="color"
                value={selected.color}
                disabled={disabled}
                aria-label="Text color"
                onChange={(event) => update(selected.id, { color: event.target.value })}
                className="h-8 w-full cursor-pointer rounded-md border border-border bg-background p-1 disabled:opacity-50"
              />
            </label>
            <div className="space-y-1 text-xs font-medium">
              <div className="flex items-center justify-between gap-1">
                <span>Background</span>
                {selected.backgroundColor ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={disabled}
                    aria-label="Clear background color"
                    title="Make background transparent"
                    onClick={() => update(selected.id, { backgroundColor: undefined })}
                    className="text-[11px] font-normal text-muted-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Clear
                  </Button>
                ) : (
                  <span className="text-[11px] font-normal text-muted-foreground">None</span>
                )}
              </div>
              {selected.backgroundColor ? (
                <input
                  type="color"
                  value={selected.backgroundColor}
                  disabled={disabled}
                  aria-label="Background color"
                  onChange={(event) => update(selected.id, { backgroundColor: event.target.value })}
                  className="h-8 w-full cursor-pointer rounded-md border border-border bg-background p-1 disabled:opacity-50"
                />
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  aria-label="Add background color"
                  onClick={() => update(selected.id, { backgroundColor: "#000000" })}
                  className="h-8 w-full justify-start gap-2 font-normal text-muted-foreground"
                >
                  <span
                    aria-hidden="true"
                    className="size-4 rounded-sm border border-dashed border-muted-foreground/60 bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,rgba(0,0,0,0.08)_3px,rgba(0,0,0,0.08)_6px)]"
                  />
                  Transparent
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium">Align</span>
            <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
              {([
                { value: "left", icon: AlignLeft, label: "Left" },
                { value: "center", icon: AlignCenter, label: "Center" },
                { value: "right", icon: AlignRight, label: "Right" },
              ] as const).map(({ value, icon: Icon, label }) => {
                const active = (selected.align ?? "center") === value;
                return (
                  <Button
                    key={value}
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Align ${label.toLowerCase()}`}
                    aria-pressed={active}
                    className={cn(
                      active && "bg-background text-foreground shadow-xs hover:bg-background",
                    )}
                    onClick={() => update(selected.id, { align: value })}
                  >
                    <Icon aria-hidden="true" />
                  </Button>
                );
              })}
            </div>
            <div className="ml-auto flex items-center gap-0.5">
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={disabled}
                aria-label="Bring text forward"
                title="Bring forward"
                onClick={() => move(selected.id, "up")}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={disabled}
                aria-label="Send text backward"
                title="Send backward"
                onClick={() => move(selected.id, "down")}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs font-medium">
              Start (seconds)
              <input
                type="number"
                min={0}
                max={selected.endSec}
                step={0.1}
                value={selected.startSec}
                disabled={disabled}
                onChange={(event) =>
                  update(selected.id, {
                    startSec: Math.min(
                      Math.max(0, Number(event.target.value) || 0),
                      selected.endSec - 0.1,
                    ),
                  })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              End (seconds)
              <input
                type="number"
                min={selected.startSec}
                max={endBound}
                step={0.1}
                value={selected.endSec}
                disabled={disabled}
                onChange={(event) =>
                  update(selected.id, {
                    endSec: Math.max(
                      Math.min(endBound, Number(event.target.value) || 0),
                      selected.startSec + 0.1,
                    ),
                  })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
