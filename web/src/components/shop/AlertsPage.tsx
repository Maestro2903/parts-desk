"use client";

import { useRows } from "@/lib/rows";
import { ChevronRight, Copy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { PanelLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { Button } from "@/components/ui/button";
import { loadAlerts, startPhoneAlerts, testAlert, when, type Alerts } from "@/lib/api";

const said = (error: unknown, or: string) => (error instanceof Error ? error.message : or);

export function AlertsPage() {
  const rows = useRows();
  const { setProblems, can } = useApp();
  const [state, setState] = useState<Alerts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const found = await loadAlerts();
      setState(found);
      setProblems(found.now.length);
    } catch (problem) {
      setError(said(problem, "Couldn't check for problems."));
    } finally {
      setBusy(false);
    }
  }, [setProblems]);
  useEffect(() => void load(), [load]);

  return (
    <div className="flex h-full flex-col">
      <PageBar title="Alerts">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
          {busy ? "Checking" : "Check again"}
        </Button>
      </PageBar>
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {!state && !error && <PanelLoading label="Checking for problems" />}
          {state && (
            <>
              <h2 className="text-2xl font-semibold tracking-tight">
                {state.now.length === 0
                  ? "Nothing needs your attention"
                  : state.now.length === 1
                    ? "1 thing needs your attention"
                    : `${state.now.length} things need your attention`}
              </h2>
              {state.now.length > 0 && (
                <ul
                  ref={rows}
                  className="mt-5 divide-y overflow-hidden rounded-xl bg-card shadow-card"
                >
                  {state.now.map((alert) => (
                    <li key={alert.id}>
                      <Link
                        href={alert.link}
                        className="flex items-center gap-4 px-4 py-3.5 transition-colors outline-none hover:bg-accent focus-visible:bg-accent"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{alert.title}</span>
                          <span className="block text-muted-foreground">{alert.detail}</span>
                        </span>
                        <span className="shrink-0 text-[0.8125rem] text-muted-foreground">
                          {when(alert.started_at)}
                        </span>
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {can("reports") && (
                <Phone topic={state.topic} onTopic={(topic) => setState({ ...state, topic })} />
              )}
              {state.over.length > 0 && (
                <>
                  <h3 className="mt-10 text-base font-semibold">Over, last 7 days</h3>
                  <ul className="mt-2 divide-y border-y">
                    {state.over.map((alert) => (
                      <li key={alert.id} className="flex justify-between gap-4 py-2.5">
                        <span>{alert.title}</span>
                        <span className="shrink-0 text-[0.8125rem] text-muted-foreground">
                          Ended {when(alert.ended_at!)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function Phone({ topic, onTopic }: { topic: string | null; onTopic: (topic: string) => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(said(error, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="phone-alerts" className="mt-10">
      <h3 id="phone-alerts" className="text-base font-semibold">
        Alerts on your phone
      </h3>
      {!topic ? (
        <>
          <p className="mt-1.5 text-muted-foreground">
            Get a notification when an order waits too long or something stops working. It uses
            ntfy, a free app that needs no account. Customer names, numbers and messages are never
            sent.
          </p>
          <Button
            className="mt-4"
            disabled={busy}
            onClick={() => void act(async () => onTopic((await startPhoneAlerts()).topic))}
          >
            Set up phone alerts
          </Button>
        </>
      ) : (
        <>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>Install the app called ntfy from the App Store or Google Play.</li>
            <li>In the app, add a subscription and paste this topic name.</li>
            <li>Allow notifications, then send a test.</li>
          </ol>
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-muted p-1.5 pl-3">
            <code className="min-w-0 flex-1 font-mono text-[0.8125rem] break-all">{topic}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(topic).then(
                  () => toast.success("Topic name copied"),
                  () => toast.error("Couldn't copy. Select the name and copy it."),
                )
              }
            >
              <Copy aria-hidden="true" />
              Copy
            </Button>
          </div>
          <p className="mt-2 text-[0.8125rem] text-muted-foreground">
            Anyone with this name can read the alerts, so share it only with staff.
          </p>
          <Button
            className="mt-4"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await testAlert();
                toast.success("Test sent. It should reach your phone in a few seconds.");
              })
            }
          >
            Send a test
          </Button>
        </>
      )}
    </section>
  );
}
