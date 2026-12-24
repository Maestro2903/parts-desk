"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { TableLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { HsnPicker } from "@/components/shop/HsnPicker";
import { Button } from "@/components/ui/button";
import { checkHsn, setHsnFor, type HsnCheck, type HsnCode } from "@/lib/api";

type Row = HsnCheck["parts"][number];
type Group = { key: string; to: HsnCode | null; parts: Row[] };

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Every part's HSN code against the official list, with the ones to fix grouped by answer. */
export function HsnPage() {
  const { can } = useApp();
  const [found, setFound] = useState<HsnCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      checkHsn().then(
        (next) => {
          setFound(next);
          setError(null);
        },
        (problem) => setError(says(problem)),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const groups = useMemo(() => {
    const all = new Map<string, Group>();
    for (const part of found?.parts ?? []) {
      if (!part.problem) continue;
      const key = part.suggestion?.code ?? "";
      const group = all.get(key) ?? { key, to: part.suggestion, parts: [] };
      group.parts.push(part);
      all.set(key, group);
    }
    // Parts nobody can guess a code for come last.
    return [...all.values()].sort(
      (a, b) => Number(!a.to) - Number(!b.to) || b.parts.length - a.parts.length,
    );
  }, [found]);

  const save = async (parts: Row[], code: string) => {
    setBusy(true);
    try {
      await setHsnFor(
        parts.map((part) => part.id),
        code,
      );
      await load();
      toast.success(
        parts.length === 1 ? `${parts[0].name}: ${code}` : `${parts.length} parts now use ${code}`,
      );
    } catch (problem) {
      toast.error(says(problem));
    } finally {
      setBusy(false);
    }
  };

  const fine = found?.parts.filter((part) => !part.problem) ?? [];
  const odd = (found?.parts.length ?? 0) - fine.length;
  return (
    <div className="flex h-full flex-col">
      <PageBar title="HSN codes" />
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {!found ? (
          error ? (
            <div role="alert" className="space-y-3 p-6">
              <p>{error}</p>
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          ) : (
            <TableLoading label="Checking the codes" />
          )
        ) : (
          <div className="mx-auto max-w-4xl space-y-8 px-4 py-7 sm:px-6">
            <div className="max-w-[65ch] space-y-2">
              <p className="text-base font-medium">
                {odd
                  ? `${odd} of ${found.parts.length} parts may need a different code.`
                  : `All ${found.parts.length} parts have a code that fits.`}
              </p>
              <p className="text-muted-foreground">
                Parts without their own code print {found.usual.code || "nothing"}
                {found.usual.text && ` (${found.usual.text.toLowerCase()})`}. Bills need at least{" "}
                {found.digits} digits.{" "}
                {can("setup") && (
                  <Link
                    href="/shop/billing"
                    className="text-foreground underline underline-offset-4"
                  >
                    Change this in Bill setup
                  </Link>
                )}
              </p>
              {odd > 0 && (
                <p className="text-muted-foreground">
                  Suggestions come from the part's name. Check them with your accountant, because
                  the code can change the GST rate.
                </p>
              )}
            </div>

            {groups.map((group) => (
              <section key={group.key} className="rounded-2xl shadow-card">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
                  <div className="min-w-0 flex-1 basis-64">
                    <h2 className="font-semibold tabular-nums">
                      {group.to ? group.to.code : "No suggestion"}
                    </h2>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {group.to ? group.to.text : "Choose the code for each of these."}
                    </p>
                  </div>
                  {group.to && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void save(group.parts, group.to!.code)}
                    >
                      {group.parts.length === 1
                        ? "Use this code"
                        : `Use for all ${group.parts.length}`}
                    </Button>
                  )}
                </div>
                <ul>
                  {group.parts.map((part) => (
                    <Line key={part.id} part={part} busy={busy} onPick={save} />
                  ))}
                </ul>
              </section>
            ))}

            {fine.length > 0 && (
              <details className="rounded-2xl shadow-card">
                <summary className="cursor-pointer rounded-2xl px-4 py-3.5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5">
                  {fine.length} {fine.length === 1 ? "part that fits" : "parts that fit"}
                </summary>
                <ul>
                  {fine.map((part) => (
                    <Line key={part.id} part={part} busy={busy} onPick={save} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function Line(props: {
  part: Row;
  busy: boolean;
  onPick: (parts: Row[], code: string) => Promise<void>;
}) {
  const { part } = props;
  return (
    <li className="flex items-center gap-4 border-t px-4 py-2.5 sm:px-5">
      <span className="min-w-0 flex-1">
        <span className="block leading-snug font-medium wrap-anywhere">{part.name}</span>
        <span className="text-[0.8125rem] text-muted-foreground">
          {part.wrong ? part.problem : part.own ? "Its own code" : "The usual code"}
        </span>
      </span>
      <HsnPicker
        label={`HSN code for ${part.name}`}
        value={part.hsn}
        empty="Choose"
        start={part.name.split(" - ")[0]}
        disabled={props.busy}
        className="w-32 shrink-0"
        onPick={(code) => void props.onPick([part], code)}
      />
    </li>
  );
}
