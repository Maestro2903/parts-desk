"use client";

import { ArrowUp, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const LONGEST = 60;

/** Takes the place of the message box while recording. Starts as soon as it appears. */
export function Recorder(props: {
  onDone: (file: Blob) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [live, setLive] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let gone = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (found) => {
        stream = found;
        const release = () => found.getTracks().forEach((track) => track.stop());
        if (gone) return release();
        const pieces: Blob[] = [];
        const made = new MediaRecorder(found, { audioBitsPerSecond: 32_000 });
        made.ondataavailable = (event) => pieces.push(event.data);
        made.onstop = () => {
          release();
          if (keep.current) latest.current.onDone(new Blob(pieces, { type: made.mimeType }));
        };
        made.start();
        recorder.current = made;
        setLive(true);
      },
      (error: DOMException) => {
        if (gone) return;
        latest.current.onError(
          error.name === "NotAllowedError"
            ? "Your browser is blocking the microphone. Allow it in the address bar, then try again."
            : "No microphone was found. Type your message instead.",
        );
      },
    );
    return () => {
      gone = true;
      if (recorder.current?.state !== "inactive") recorder.current?.stop();
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const full = seconds >= LONGEST;
  useEffect(() => {
    if (!live) return;
    if (full) {
      recorder.current?.pause();
      return;
    }
    const timer = setInterval(() => setSeconds((now) => now + 1), 1000);
    return () => clearInterval(timer);
  }, [live, full]);

  return (
    <div className="mx-auto flex max-w-3xl items-center gap-3 rounded-[1.375rem] bg-muted p-1">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label="Delete recording"
        className="rounded-full"
        onClick={props.onCancel}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <p role="status" className="flex min-w-0 flex-1 items-center gap-2.5 text-[0.9375rem]">
        {live && !full && (
          <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" />
        )}
        <span className="truncate">
          {!live ? "Allow the microphone to start" : full ? "One minute is the limit" : "Recording"}
        </span>
      </p>
      <span className="text-[0.9375rem] tabular-nums" aria-hidden="true">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </span>
      <Button
        type="button"
        size="icon"
        aria-label="Send voice note"
        disabled={!live || seconds < 1}
        className="rounded-full disabled:opacity-30"
        onClick={() => {
          keep.current = true;
          recorder.current?.stop();
        }}
      >
        <ArrowUp className="size-4.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
