import { cn } from "cn";
import { ImagePlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Shows a photo, or a place to drop one. On a phone it offers the camera too. */
export function PhotoField(props: {
  src: string | null;
  alt: string;
  busy?: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
  className?: string;
}) {
  const [over, setOver] = useState(false);
  const input = (
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp"
      aria-label={props.src ? "Change the photo" : "Add a photo"}
      disabled={props.busy}
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Choosing the same file again should still count.
        event.target.value = "";
        if (file) props.onPick(file);
      }}
      className="absolute inset-0 cursor-pointer opacity-0 file:cursor-pointer"
    />
  );
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !props.busy) props.onPick(file);
      }}
      className={cn(
        "relative grid h-44 place-items-center overflow-hidden rounded-xl bg-muted focus-within:ring-2 focus-within:ring-ring",
        !props.src && "outline-1 -outline-offset-1 outline-input outline-dashed",
        over && "bg-accent ring-2 ring-ring",
        props.className,
      )}
    >
      {props.src ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={props.src}
            alt={props.alt}
            className="absolute inset-0 size-full object-contain"
          />
          <div className="absolute right-2 bottom-2 flex gap-1.5">
            <Button asChild size="sm" variant="outline" className="relative bg-card">
              <label>
                {props.busy ? "Saving" : "Change"}
                {input}
              </label>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={props.busy}
              onClick={props.onRemove}
              className="bg-card"
            >
              Remove
            </Button>
          </div>
        </>
      ) : (
        <>
          <span className="pointer-events-none grid justify-items-center gap-1.5 text-center text-muted-foreground">
            <ImagePlus className="size-6" strokeWidth={1.5} aria-hidden="true" />
            <span className="font-medium text-foreground">
              {props.busy ? "Saving the photo" : "Add a photo"}
            </span>
            <span className="text-[0.8125rem]">Drop one here, or choose a JPG, PNG or WebP</span>
          </span>
          {input}
        </>
      )}
    </div>
  );
}
