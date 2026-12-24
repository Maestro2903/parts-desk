"use client";

import { Loader2, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** A customer's voice note or photo. It is loaded with a call, because it needs a sign-in. */
export function MediaView(props: { kind: "voice" | "image"; load: () => Promise<Blob> }) {
  const { kind, load } = props;
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  const open = () => {
    setState("loading");
    load().then(
      (file) => {
        setUrl(URL.createObjectURL(file));
        setState("idle");
      },
      () => setState("failed"),
    );
  };
  // Photos show at once. A voice note is only fetched when someone wants to hear it.
  useEffect(() => {
    if (kind === "image") open();
  }, [kind]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  if (url && kind === "image") {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="mb-1.5 block">
        <img
          src={url}
          alt="Sent by the customer"
          className="max-h-64 w-auto max-w-full rounded-xl"
        />
      </a>
    );
  }
  if (url) return <audio src={url} controls autoPlay className="mb-1.5 h-10 w-64 max-w-full" />;
  if (state === "failed") {
    return (
      <Button size="sm" variant="outline" className="mb-1.5 flex" onClick={open}>
        {kind === "voice" ? "Couldn't play it. Try again" : "Couldn't show it. Try again"}
      </Button>
    );
  }
  if (kind === "image") return <span className="mb-1.5 block h-40 w-56 rounded-xl bg-muted" />;
  return (
    <Button
      size="sm"
      variant="outline"
      className="mb-1.5 flex rounded-full"
      disabled={state === "loading"}
      onClick={open}
    >
      {state === "loading" ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : (
        <Play aria-hidden="true" />
      )}
      Play voice note
    </Button>
  );
}
