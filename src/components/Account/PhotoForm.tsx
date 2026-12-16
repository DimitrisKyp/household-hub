"use client";

// Your profile photo: pick any picture the browser can open; it's cropped to the middle square,
// made 256×256 and sent as a JPEG (a few tens of KB), so the server only ever stores small images.
import { useId, useRef, useState, useTransition } from "react";
import Button from "@/components/ui/Button";
import { FormError, FormSuccess } from "@/components/ui/Field";
import { useTranslations } from "@/i18n/client";
import { removePhotoAction, uploadPhotoAction, type PhotoState } from "@/lib/actions/account";

const SIZE = 256;

/** The middle square of the picture, SIZE×SIZE, as a JPEG. Throws if the browser can't open it. */
async function squarePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  // JPEG has no transparency: a transparent PNG gets the app's dark background, not black.
  context.fillStyle = "#1e293b";
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("Couldn't encode"))), "image/jpeg", 0.85),
  );
}

type PhotoFormProps = {
  name: string;
  /** What the top bar shows now: the uploaded photo, else the Google picture, else null (initials). */
  photoUrl: string | null;
  /** Whether that's an uploaded photo (which can be removed). */
  uploaded: boolean;
};

export default function PhotoForm({ name, photoUrl, uploaded }: PhotoFormProps) {
  const t = useTranslations("account");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<PhotoState>({});
  const [pending, startTransition] = useTransition();
  const initials = name
    .split(" ")
    .map(part => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const upload = (file: File) =>
    startTransition(async () => {
      let photo: Blob;
      try {
        photo = await squarePhoto(file);
      } catch {
        setState({ error: t("photo.errors.unreadable") });
        return;
      }
      const formData = new FormData();
      formData.set("photo", photo, "photo.jpg");
      setState(await uploadPhotoAction(formData));
    });

  return (
    <div className="space-y-2">
      {/* One row: the photo, then its buttons with the hint under them. */}
      <div className="flex items-center gap-3">
        {photoUrl ? (
          // A plain img: the uploaded photo is already small and needs the signed-in cookie.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl}
            alt={t("photo.current")}
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-white/10"
          />
        ) : (
          <div
            role="img"
            aria-label={t("photo.none")}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-violet-500 text-base font-bold text-slate-950"
          >
            {initials}
          </div>
        )}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              id={`${id}-photo`}
              type="file"
              accept="image/*"
              className="sr-only"
              // Reached through the button next to it, so it's not a second tab stop.
              tabIndex={-1}
              aria-label={t("photo.choose")}
              aria-describedby={`${id}-photo-hint`}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) upload(file);
              }}
            />
            <Button variant="secondary" size="xs" pending={pending} data-needs-connection onClick={() => input.current?.click()}>
              {pending ? t("photo.uploading") : uploaded ? t("photo.change") : t("photo.choose")}
            </Button>
            {uploaded ? (
              <Button
                variant="secondary"
                size="xs"
                disabled={pending}
                data-needs-connection
                onClick={() => startTransition(async () => setState(await removePhotoAction()))}
              >
                {t("photo.remove")}
              </Button>
            ) : null}
          </div>
          <p id={`${id}-photo-hint`} className="text-xs leading-4 text-slate-500">
            {t("photo.hint")}
          </p>
        </div>
      </div>
      <FormError message={state.error} />
      <FormSuccess message={state.success} />
    </div>
  );
}
