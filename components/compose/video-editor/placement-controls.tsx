"use client";

import { ChevronDown, ChevronRight, Maximize, Move } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { VideoPlacement } from "@/lib/videos/composition";

/**
 * Shared open/collapsed state for per-clip Placement sections. Selecting a
 * clip always re-opens its placement (an explicit collapse only sticks until
 * the selection changes), and a lone clip starts open.
 */
export function usePlacementExpansion(selectedId: string | null, ids: string[]) {
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (selectedId) {
      setOverrides((current) =>
        current[selectedId] === true ? current : { ...current, [selectedId]: true },
      );
    }
  }, [selectedId]);

  function isOpen(id: string): boolean {
    if (id in overrides) return overrides[id];
    return selectedId === id || ids.length === 1;
  }

  function toggle(id: string) {
    setOverrides((current) => ({ ...current, [id]: !isOpen(id) }));
  }

  return { isOpen, toggle };
}

export function PlacementDisclosure({
  open,
  onToggle,
  disabled,
  onFullFrame,
  fullFrameAriaLabel,
  showMoveIcon = false,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  disabled: boolean;
  onFullFrame: () => void;
  fullFrameAriaLabel: string;
  showMoveIcon?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mt-2 border-t border-border pt-2">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={open}
          disabled={disabled}
          onClick={onToggle}
          className="min-h-6 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          {open ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
          {showMoveIcon ? <Move className="size-3" aria-hidden="true" /> : null}
          Placement
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={disabled}
          aria-label={fullFrameAriaLabel}
          title="Fill the whole frame"
          onClick={onFullFrame}
        >
          <Maximize aria-hidden="true" />
          Full frame
        </Button>
      </div>
      {open ? <div className="mt-2 space-y-2.5">{children}</div> : null}
    </div>
  );
}

const PLACEMENT_FIELDS = [
  { key: "x", label: "X", min: 0, ariaName: "X" },
  { key: "y", label: "Y", min: 0, ariaName: "Y" },
  { key: "width", label: "Width", min: 0.1, ariaName: "width" },
  { key: "height", label: "Height", min: 0.1, ariaName: "height" },
] as const;

export function PlacementSliders({
  placement,
  onPatch,
  disabled,
  kindLabel,
  fileName,
}: {
  placement: VideoPlacement;
  onPatch: (patch: Partial<VideoPlacement>) => void;
  disabled: boolean;
  kindLabel: string;
  fileName: string;
}) {
  return (
    <>
      {[PLACEMENT_FIELDS.slice(0, 2), PLACEMENT_FIELDS.slice(2)].map((row, rowIndex) => (
        <div key={rowIndex} className="grid grid-cols-2 gap-2.5">
          {row.map((field) => (
            <label key={field.key} className="block space-y-1 text-[11px] font-medium">
              <span className="flex justify-between gap-1">
                <span>{field.label}</span>
                <span className="font-mono font-normal tabular-nums text-muted-foreground">
                  {Math.round(placement[field.key] * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={field.min}
                max={1}
                step={0.01}
                value={placement[field.key]}
                disabled={disabled}
                aria-label={`${kindLabel} ${field.ariaName} for ${fileName}`}
                onChange={(e) => onPatch({ [field.key]: Number(e.target.value) })}
                className="h-1.5 w-full accent-brand"
              />
            </label>
          ))}
        </div>
      ))}
    </>
  );
}
