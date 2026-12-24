"use client";

import { useRows } from "@/lib/rows";
import { Glide } from "@/components/Glide";
import { cn } from "cn";
import { Check, ChevronDown, Copy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/AppShell";
import { SearchBox } from "@/components/Catalogue";
import { TableLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { Pager } from "@/components/Pager";
import { HsnPicker, useHsnSearch } from "@/components/shop/HsnPicker";
import { Button } from "@/components/ui/button";
import {
  checkHsn,
  setHsnFor,
  type HsnChange,
  type HsnCheck,
  type HsnCode,
  type HsnPart,
} from "@/lib/api";

type Tab = "check" | "parts" | "find";
/** Parts with the same answer: one new code, one new rate, or no idea. */
type Group = { key: string; to: HsnCode | null; rate: number | null; parts: HsnPart[] };
type Save = (changes: HsnChange[], done: string) => Promise<void>;

const SIZE = 25;
const TRY = ["Brake shoe", "Air filter", "Engine oil", "Bearing", "8714"];
const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";
const many = (count: number) => `${count} ${count === 1 ? "part" : "parts"}`;
/** "Front Brake Shoe - Honda Activa 6G" is a front brake shoe. */
const kind = (part: HsnPart) => part.name.split(" - ")[0];
const ids = (parts: HsnPart[]) => parts.map((part) => part.id);

const grouped = (parts: HsnPart[]) => {
  const all = new Map<string, Group>();
  for (const part of parts) {
    if (!part.todo) continue;
    const rate = part.todo === "rate" ? part.usual_rate : null;
    const key = rate === null ? (part.suggestion?.code ?? "") : `${rate}% ${part.rate} ${part.hsn}`;
    const group = all.get(key) ?? { key, to: part.suggestion, rate, parts: [] };
    group.parts.push(part);
    all.set(key, group);
  }
  // Those that need someone to think come first, then the largest.
  const known = (group: Group) => Number(group.to !== null || group.rate !== null);
  return [...all.values()].sort((a, b) => known(a) - known(b) || b.parts.length - a.parts.length);
};

export function HsnPage() {
  const { can } = useApp();
  const [found, setFound] = useState<HsnCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("check");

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

  const save: Save = async (changes, done) => {
    setBusy(true);
    const before: HsnChange[] = [];
    try {
      for (const change of changes) before.push(...(await setHsnFor(change)).before);
      await load();
      toast.success(done, {
        action: {
          label: "Undo",
          onClick: () =>
            void Promise.all(before.map(setHsnFor))
              .then(() => toast("Put back as it was"))
              .catch((problem) => toast.error(says(problem)))
              .finally(() => void load()),
        },
      });
    } catch (problem) {
      // Some may have been saved before one failed.
      await load();
      toast.error(says(problem));
    } finally {
      setBusy(false);
    }
  };

  const todo = found?.parts.filter((part) => part.todo).length ?? 0;
  const tabs: [Tab, string, number | null][] = [
    ["check", "To check", todo],
    ["parts", "All parts", found?.parts.length ?? 0],
    ["find", "Find a code", null],
  ];
  return (
    <div className="flex h-full flex-col">
      <PageBar title="HSN codes" />
      <div className="shrink-0 border-b px-3 lg:px-4">
        <div role="group" aria-label="Show" className="relative flex gap-1">
          <Glide className="z-10 border-b-2 border-foreground" />
          {tabs.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "tab-box -mb-px h-12 px-3 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground lg:h-14",
                tab === id && "text-foreground",
              )}
            >
              {label}
              {found && count !== null && (
                <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {tab === "find" ? (
          <Find />
        ) : !found ? (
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
          <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
            {found.tax_mode === "none" && (
              <p className="mb-5 text-look">
                Your bills don't show HSN codes, because Bill setup says the shop isn't registered
                for GST.
              </p>
            )}
            {tab === "check" ? (
              <ToCheck found={found} todo={todo} busy={busy} save={save} setup={can("setup")} />
            ) : (
              <AllParts parts={found.parts} busy={busy} save={save} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function ToCheck(props: {
  found: HsnCheck;
  todo: number;
  busy: boolean;
  save: Save;
  setup: boolean;
}) {
  const { found, busy, save } = props;
  const groups = useMemo(() => grouped(found.parts), [found]);
  const ready = groups.filter((group) => group.to);
  const count = ready.reduce((sum, group) => sum + group.parts.length, 0);
  const rows = useRows();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg font-semibold">
            {props.todo
              ? `${many(props.todo)} to check`
              : `All ${many(found.parts.length)} are fine`}
          </h2>
          <p className="mt-1 max-w-[62ch] text-muted-foreground">
            Parts without their own code print {found.usual.code || "no code"}.{" "}
            {props.setup && (
              <Link href="/shop/billing" className="text-foreground underline underline-offset-4">
                Change it in Bill setup
              </Link>
            )}
            {props.setup && "."}
            {props.todo > 0 &&
              " Suggestions come from the part's name, so let your accountant see them once."}
          </p>
        </div>
        {ready.length > 1 && (
          <Button
            disabled={busy}
            onClick={() =>
              void save(
                ready.map((group) => ({ ids: ids(group.parts), hsn: group.to!.code })),
                `${many(count)} updated`,
              )
            }
          >
            {busy ? "Saving" : `Use all suggestions (${count})`}
          </Button>
        )}
      </div>
      {groups.length > 0 && (
        <ul ref={rows} className="mt-6 divide-y rounded-2xl shadow-card">
          {groups.map((group) => (
            <Suggestion key={group.key} group={group} busy={busy} save={save} />
          ))}
        </ul>
      )}
    </>
  );
}

function Suggestion({ group, busy, save }: { group: Group; busy: boolean; save: Save }) {
  const { parts, to, rate } = group;
  const lost = !to && rate === null;
  const [open, setOpen] = useState(lost);
  const kinds = [...new Set(parts.map(kind))];
  const now = [...new Set(parts.map((part) => part.hsn || "no code"))];
  return (
    <li className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="leading-snug font-semibold wrap-anywhere">
            {kinds.slice(0, 3).join(", ")}
            {kinds.length > 3 && ` and ${kinds.length - 3} more`}
          </h3>
          <p className="mt-1.5 tabular-nums">
            {rate !== null ? (
              <>
                <span className="text-muted-foreground">GST {parts[0].rate}% to </span>
                <span className="font-medium">{rate}%</span>
                <span className="text-muted-foreground">, the usual rate for {parts[0].hsn}</span>
              </>
            ) : to ? (
              <>
                <span className="text-muted-foreground">{now.join(", ")} to </span>
                <span className="font-medium">{to.code}</span>
                {to.rate !== null && (
                  <span className="text-muted-foreground">, usually {to.rate}% GST</span>
                )}
              </>
            ) : (
              <span className="text-look">
                {parts[0].problem}. Choose one for {parts.length === 1 ? "it" : "each"}.
              </span>
            )}
          </p>
          {to && <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{to.text}</p>}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="mt-2 inline-flex items-center gap-1 rounded text-[0.8125rem] font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open ? "Hide" : "Show"} {many(parts.length)}
            <ChevronDown
              className={cn("size-3.5 transition-transform", open && "rotate-180")}
              aria-hidden="true"
            />
          </button>
        </div>
        {!lost && (
          <div className="flex shrink-0 gap-2">
            {to && !parts[0].problem && now.length === 1 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void save(
                    [{ ids: ids(parts), hsn: now[0] }],
                    `${many(parts.length)} stay on ${now[0]}`,
                  )
                }
              >
                Keep {now[0]}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void save(
                  [
                    rate === null
                      ? { ids: ids(parts), hsn: to!.code }
                      : { ids: ids(parts), gst_rate: rate },
                  ],
                  rate === null
                    ? `${many(parts.length)} now use ${to!.code}`
                    : `${many(parts.length)} now at ${rate}% GST`,
                )
              }
            >
              Use {rate === null ? to!.code : `${rate}%`}
            </Button>
          </div>
        )}
      </div>
      {open && (
        <ul className="mt-3 animate-rise divide-y border-t">
          {parts.map((part) => (
            <li key={part.id} className="flex items-center gap-4 py-2">
              <span className="min-w-0 flex-1 leading-snug wrap-anywhere">{part.name}</span>
              <Pick part={part} busy={busy} save={save} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Pick({ part, busy, save }: { part: HsnPart; busy: boolean; save: Save }) {
  return (
    <HsnPicker
      label={`HSN code for ${part.name}`}
      value={part.hsn}
      empty="Choose"
      start={kind(part)}
      clear={part.own ? "Use the usual code" : undefined}
      disabled={busy}
      className="w-32 shrink-0"
      onPick={(code) => void save([{ ids: [part.id], hsn: code || null }], `${part.name} saved`)}
    />
  );
}

function AllParts({ parts, busy, save }: { parts: HsnPart[]; busy: boolean; save: Save }) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = parts.filter((part) => {
    const all = `${part.name} ${part.sku} ${part.hsn}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });
  const last = Math.max(1, Math.ceil(shown.length / SIZE));
  const at = Math.min(page, last);
  return (
    <>
      <SearchBox
        label="Search by part or code"
        value={text}
        onChange={(next) => {
          setText(next);
          setPage(1);
        }}
        className="max-w-md"
      />
      {shown.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">No part matches that.</p>
      ) : (
        <>
          <ul className="mt-4 divide-y rounded-2xl shadow-card">
            {shown.slice((at - 1) * SIZE, at * SIZE).map((part) => (
              <li key={part.id} className="flex items-center gap-4 px-4 py-2.5 sm:px-5">
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug font-medium wrap-anywhere">{part.name}</span>
                  <span
                    className={cn(
                      "mt-0.5 line-clamp-1 text-[0.8125rem] text-muted-foreground",
                      part.problem && "text-look",
                    )}
                  >
                    {part.problem ?? part.text}
                  </span>
                </span>
                <span className="w-24 shrink-0 text-right text-[0.8125rem] text-muted-foreground tabular-nums max-sm:hidden">
                  {part.rate !== null && `${part.rate}% GST`}
                </span>
                <Pick part={part} busy={busy} save={save} />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <Pager page={at} size={SIZE} total={shown.length} what="parts" onPage={setPage} />
          </div>
        </>
      )}
    </>
  );
}

/** The whole official list, for looking something up without changing a part. */
function Find() {
  const [text, setText] = useState("");
  const { found, failed } = useHsnSearch(text);
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <SearchBox label="What is it, or the start of a code" value={text} onChange={setText} />
      {!text.trim() && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[0.8125rem] text-muted-foreground">Try</span>
          {TRY.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setText(example)}
              className="h-8 rounded-full px-3 text-[0.8125rem] font-medium text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {example}
            </button>
          ))}
        </div>
      )}
      {failed ? (
        <p role="alert" className="mt-6 text-destructive">
          The search didn't work. Try again.
        </p>
      ) : found?.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">
          Nothing matches. Try fewer or simpler words.
        </p>
      ) : (
        found && (
          <ul className="mt-4 divide-y rounded-2xl shadow-card">
            {found.map((code) => (
              <Found key={code.code} {...code} />
            ))}
          </ul>
        )
      )}
      <p className="mt-4 text-[0.8125rem] text-muted-foreground">
        Codes are from the GST portal's list. Rates are shown for common spare parts, from{" "}
        <a
          href="https://comtax.wb.gov.in/GST/GST_PPU/CONSOLIDATED%20GST%20RATE%20CHART%20OF%20GOODS_20260416.pdf"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          a tax department chart
        </a>{" "}
        with changes up to 31 March 2026.
      </p>
    </div>
  );
}

function Found({ code, text, rate }: HsnCode) {
  const [copied, setCopied] = useState(false);
  return (
    <li className="flex items-start gap-4 px-4 py-3 sm:px-5">
      <span className="w-20 shrink-0 font-semibold tabular-nums">{code}</span>
      <span className="min-w-0 flex-1 leading-snug">
        {text}
        {rate !== null && (
          <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
            Usually {rate}% GST
          </span>
        )}
      </span>
      <Button
        size="icon"
        variant="ghost"
        aria-label={copied ? `${code} copied` : `Copy ${code}`}
        className="-my-1.5 shrink-0 text-muted-foreground"
        onClick={() =>
          void navigator.clipboard.writeText(code).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => toast.error("Couldn't copy it"),
          )
        }
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </li>
  );
}
