"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageBar } from "@/components/PageBar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadWhatsApp, when, type WhatsAppState } from "@/lib/api";
import { CHAT_URL } from "@/lib/site";

const WEBHOOK = `${CHAT_URL}/api/whatsapp`;

const KEYS: [string, string][] = [
  ["WHATSAPP_PHONE_NUMBER_ID", "The phone number ID from API Setup. It isn't the phone number."],
  ["WHATSAPP_TOKEN", "The token from step 2."],
  ["WHATSAPP_APP_SECRET", "In your Meta app: App settings, Basic, App secret."],
  ["WHATSAPP_VERIFY_TOKEN", "Make up a long random word. You'll paste it into Meta in step 4."],
];

export function WhatsAppPage() {
  const [state, setState] = useState<WhatsAppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setState(await loadWhatsApp());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn't check WhatsApp.");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <div className="flex h-full flex-col">
      <PageBar title="WhatsApp">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
          {busy ? "Checking" : "Check again"}
        </Button>
      </PageBar>
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : !state ? (
            <Skeleton className="h-20" />
          ) : (
            <Summary state={state} />
          )}

          <h3 className="mt-10 text-base font-semibold">
            {state?.sandbox ? "How to connect a real number" : "How to connect it"}
          </h3>
          <ol className="mt-2 divide-y border-y">
            <Step number={1} title="Make a Meta app">
              <p>
                Open the <Out href="https://developers.facebook.com/apps">Meta App Dashboard</Out>,
                choose Create App, then the use case "Connect with customers through WhatsApp". On
                the API Setup page Meta gives you a test number. Add your own phone there as a "To"
                number.
              </p>
            </Step>
            <Step number={2} title="Make a token that lasts">
              <p>
                In <Out href="https://business.facebook.com/latest/settings">Business Settings</Out>
                , open System users and add one. Assign your app and your WhatsApp account to it
                with full control, then choose Generate token with the permissions
                whatsapp_business_messaging, whatsapp_business_management and business_management.
              </p>
              <p>
                The token on the API Setup page stops working quickly, so use it only for a first
                try. If you pick a token that expires, replace it before that day.
              </p>
            </Step>
            <Step number={3} title="Add four settings in Render">
              <p>
                Open the service parts-desk-api, then Environment. Keep these private: anyone who
                has them can send messages as your shop.
              </p>
              <dl className="mt-3 space-y-2.5">
                {KEYS.map(([name, hint]) => (
                  <div key={name}>
                    <dt className="flex items-center gap-2 text-foreground">
                      <code className="font-mono text-[0.8125rem] break-all">{name}</code>
                      {state && !state.missing.includes(name) && (
                        <span className="flex items-center gap-1 text-[0.8125rem] font-medium text-brand">
                          <Check className="size-3.5" aria-hidden="true" />
                          Set
                        </span>
                      )}
                    </dt>
                    <dd>{hint}</dd>
                  </div>
                ))}
              </dl>
            </Step>
            <Step number={4} title="Point WhatsApp at this shop">
              <p>
                In your Meta app, open Use cases, Customize, Configuration. Paste this as the
                Callback URL, and your verify token below it. Save, then subscribe to "messages".
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-muted p-1.5 pl-3">
                <code className="min-w-0 flex-1 font-mono text-[0.8125rem] break-all text-foreground">
                  {WEBHOOK}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void navigator.clipboard.writeText(WEBHOOK).then(
                      () => toast.success("Address copied"),
                      () => toast.error("Couldn't copy. Select the address and copy it."),
                    )
                  }
                >
                  <Copy aria-hidden="true" />
                  Copy
                </Button>
              </div>
            </Step>
            <Step number={5} title="Send a test order">
              <p>
                From your phone, send the test number "activa horn 1". The order appears under
                Orders, and approving it sends the confirmation back to your phone.
              </p>
            </Step>
          </ol>

          <h3 className="mt-10 text-base font-semibold">Good to know</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted-foreground">
            <li>
              WhatsApp only allows free-form replies for 24 hours after the customer last wrote.
              Approve within that time, or the confirmation can't be sent.
            </li>
            <li>
              Meta gives each number 1,000 free replies a month and charges after that. Without a
              payment method, replies stop at the limit.
            </li>
            <li>
              Voice notes and photos of lists are read with a real number. The free test number
              can't pass them on, so there the customer is asked to type.
            </li>
          </ul>
        </div>
      </main>
    </div>
  );
}

function Summary({ state }: { state: WhatsAppState }) {
  const connected = (state.sandbox || state.missing.length === 0) && !state.problem;
  return (
    <section aria-label="Connection" className="space-y-1.5">
      <h2 className="text-2xl font-semibold tracking-tight">
        {connected
          ? state.sandbox
            ? "The WhatsApp test number is connected"
            : "WhatsApp is connected"
          : state.problem
            ? "WhatsApp isn't working"
            : "WhatsApp isn't connected yet"}
      </h2>
      <p className="text-[0.9375rem] text-muted-foreground">
        {connected
          ? `${
              state.sandbox
                ? `From the phone that sent START, send an order to ${state.number}. ${Math.min(state.replies, 25)} of 25 test replies used.`
                : `Customers can order on ${state.number}${state.name ? ` (${state.name})` : ""}.`
            } ${
              state.last_message
                ? `Last message: ${when(state.last_message)}.`
                : state.sandbox
                  ? "No messages yet."
                  : "No messages yet. If you've sent one, check step 4."
            }`
          : (state.problem ??
            `${state.missing.length} of 4 settings are missing. Customers can still order in the web chat.`)}
      </p>
      {state.failed > 0 && (
        <p className="text-destructive">
          {state.failed} {state.failed === 1 ? "reply" : "replies"} didn't reach the customer in the
          last 7 days. The reason is shown in the order's messages.
        </p>
      )}
    </section>
  );
}

function Step(props: { number: number; title: string; children: React.ReactNode }) {
  return (
    <li className="py-5">
      <h4 className="text-[0.9375rem] font-medium">
        {props.number}. {props.title}
      </h4>
      <div className="mt-1.5 space-y-2 leading-relaxed text-muted-foreground">{props.children}</div>
    </li>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </a>
  );
}
