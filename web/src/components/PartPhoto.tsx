import { cn } from "cn";
import { CATEGORIES } from "@/components/categories";
import { photoUrl, type Part } from "@/lib/api";

/** A part's photo, or its category's icon when it has none. */
export function PartPhoto(props: {
  part: Pick<Part, "id" | "image" | "category">;
  className?: string;
}) {
  const { icon: Icon } = CATEGORIES[props.part.category];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground",
        props.className,
      )}
    >
      {props.part.image ? (
        // The server already makes a small copy, so there is nothing left for next/image to do.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl(props.part, true)}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : (
        <Icon className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
      )}
    </span>
  );
}

const SIDE = 1400;

/** Shrink a photo before sending it. Phone photos are often larger than a server accepts. */
export async function shrink(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("That file can't be read as a photo. Use a JPG, PNG or WebP.");
  });
  const scale = Math.min(1, SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const paint = canvas.getContext("2d");
  if (!paint) throw new Error("This browser can't prepare the photo. Try another one.");
  paint.fillStyle = "#fff";
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((done, fail) =>
    canvas.toBlob(
      (blob) => (blob ? done(blob) : fail(new Error("The photo couldn't be prepared."))),
      "image/jpeg",
      0.86,
    ),
  );
}
