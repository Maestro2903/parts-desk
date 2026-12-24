"use client";

import { ChevronLeft, ChevronRight, Download, FileText, Loader2, Printer, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { BillPaper } from "@/components/BillPaper";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { billFile, loadBills, type SavedBill } from "@/lib/api";

/** Prints the PDF itself, so paper and file are the same. Phones open it and print from there. */
async function print(bill: SavedBill) {
  const file = billFile(bill.order_id, bill.kind);
  if (matchMedia("(pointer: coarse)").matches) {
    window.open(file, "_blank", "noreferrer");
    return;
  }
  const answer = await fetch(file);
  if (!answer.ok) throw new Error("The bill didn't load.");
  const url = URL.createObjectURL(await answer.blob());
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
    } catch {
      window.open(file, "_blank", "noreferrer");
    }
  };
  document.body.append(frame);
  // The print window needs the file for as long as it is open.
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 300_000);
}

/** One saved bill, to read, print or save, with the ones around it a key away. */
export function BillPreview(props: {
  bills: SavedBill[];
  at: number | null;
  onAt: (at: number | null) => void;
  /** Off when it was opened from that order. */
  orderLink?: boolean;
}) {
  const { bills, at, onAt } = props;
  const [printing, setPrinting] = useState(false);
  const bill = at === null ? undefined : bills[at];
  const step = (by: number) => at !== null && bills[at + by] && onAt(at + by);
  return (
    <Dialog open={Boolean(bill)} onOpenChange={(open) => !open && onAt(null)}>
      {bill && (
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            if (event.key === "ArrowRight") step(1);
          }}
          className="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[94dvh] sm:max-w-[min(54rem,calc(100vw-2rem))] sm:rounded-xl"
        >
          <header className="flex h-14 shrink-0 items-center gap-1.5 border-b pr-2 pl-4">
            <div className="mr-auto min-w-0">
              <DialogTitle className="truncate text-sm leading-5 font-semibold tabular-nums">
                {bill.number}
              </DialogTitle>
              {props.orderLink && (
                <Link
                  href={`/shop?order=${bill.order_id}`}
                  className="block w-fit rounded text-[0.8125rem] leading-4 text-muted-foreground tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Order {bill.order_no}
                </Link>
              )}
            </div>
            {bills.length > 1 && (
              <div className="mr-1 flex">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Bill before"
                  disabled={at === 0}
                  onClick={() => step(-1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Next bill"
                  disabled={at === bills.length - 1}
                  onClick={() => step(1)}
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={printing}
              onClick={async () => {
                setPrinting(true);
                await print(bill).catch(() => toast.error("The bill didn't load. Try again."));
                setPrinting(false);
              }}
            >
              {printing ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Printer aria-hidden="true" />
              )}
              <span className="max-sm:sr-only">Print</span>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a
                href={billFile(bill.order_id, bill.kind)}
                download={`${bill.number.replaceAll("/", "-")}.pdf`}
              >
                <Download aria-hidden="true" />
                <span className="max-sm:sr-only">PDF</span>
              </a>
            </Button>
            <DialogClose asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X aria-hidden="true" />
              </Button>
            </DialogClose>
          </header>
          <div
            key={bill.id}
            className="scrollbar-thin min-h-0 flex-1 overflow-y-auto bg-canvas p-3 sm:p-6"
          >
            <BillPaper bill={bill.data} />
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Opens one order's bill or credit note over the order. */
export function OpenBill(props: { orderId: string; number: string; kind: "bill" | "credit" }) {
  const [bill, setBill] = useState<SavedBill | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const { bills } = await loadBills(props.number, props.kind, "", 1, 25);
            const found = bills.find((one) => one.order_id === props.orderId);
            if (!found) throw new Error();
            setBill(found);
            setOpen(true);
          } catch {
            toast.error("The bill didn't load. Try again.");
          }
          setBusy(false);
        }}
      >
        <FileText aria-hidden="true" />
        {props.kind === "bill" ? "Open bill" : "Credit note"}
      </Button>
      <BillPreview
        bills={bill ? [bill] : []}
        at={open ? 0 : null}
        onAt={(at) => setOpen(at !== null)}
      />
    </>
  );
}
