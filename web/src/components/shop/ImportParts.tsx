import { cn } from "cn";
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/components/categories";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { importParts, rupees, type ImportResult, type ImportRow, type Part } from "@/lib/api";

const COLUMNS = {
  sku: "Number",
  name: "Part",
  brand: "Brand",
  category: "Category",
  stock_qty: "In stock",
  price_paise: "Price (rupees)",
  min_stock: "Low at",
  location: "Shelf",
} as const;
const NEEDED = ["name", "category", "stock_qty", "price_paise"] as const;

/** A spreadsheet reads a cell starting with = or + as a formula, so those are made plain text. */
const cell = (value: string | number) => {
  const text = String(value);
  return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

export const download = (parts: Part[]) => {
  const rows = [
    Object.values(COLUMNS),
    ...parts.map((part) => [
      part.sku,
      part.name,
      part.brand,
      CATEGORIES[part.category].label,
      part.stock_qty,
      part.price_paise / 100,
      part.min_stock,
      part.location ?? "",
    ]),
  ];
  const file = new Blob(["\ufeff", rows.map((row) => row.map(cell).join(",")).join("\r\n")], {
    type: "text/csv",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "parts-desk-stock.csv";
  link.click();
  URL.revokeObjectURL(link.href);
};

/** Read CSV text, allowing for quotes, commas and line breaks inside a cell. */
const readCsv = (text: string) => {
  // Download puts ' before a cell that a spreadsheet would run as a formula.
  const clean = (cell: string) => cell.trim().replace(/^'(?=[=+\-@])/, "");
  const rows: string[][] = [[]];
  let value = "";
  let quoted = false;
  const source = text.replace(/^\ufeff/, "");
  for (let i = 0; i < source.length; i++) {
    const letter = source[i];
    if (quoted) {
      if (letter !== '"') value += letter;
      else if (source[i + 1] === '"') value += source[++i];
      else quoted = false;
    } else if (letter === '"') quoted = true;
    else if (letter === "," || letter === "\n") {
      rows[rows.length - 1].push(clean(value));
      value = "";
      if (letter === "\n") rows.push([]);
    } else if (letter !== "\r") value += letter;
  }
  rows[rows.length - 1].push(clean(value));
  return rows
    .map((cells, index) => ({ line: index + 1, cells }))
    .filter((row) => row.cells.some(Boolean));
};

const parse = (text: string): { rows: ImportRow[]; lines: number[] } => {
  const [head, ...body] = readCsv(text);
  const titles = head?.cells.map((title) => title.toLowerCase()) ?? [];
  const at = (key: keyof typeof COLUMNS) => titles.indexOf(COLUMNS[key].toLowerCase());
  const missing = NEEDED.filter((key) => at(key) < 0).map((key) => COLUMNS[key]);
  if (missing.length) {
    throw new Error(
      `The file has no column called ${missing.join(" or ")}. Start from a download.`,
    );
  }
  if (!body.length) throw new Error("The file has no parts in it.");
  if (body.length > 2000) throw new Error("That is over 2,000 rows. Split the file in two.");
  const lines: number[] = [];
  const rows = body.map(({ line, cells }) => {
    const get = (key: keyof typeof COLUMNS) => (at(key) < 0 ? "" : (cells[at(key)] ?? ""));
    const whole = (key: "stock_qty" | "min_stock") => {
      const number = Number(get(key));
      if (get(key) === "" || !Number.isInteger(number) || number < 0 || number > 99999) {
        throw new Error(`Row ${line}: "${COLUMNS[key]}" must be a whole number.`);
      }
      return number;
    };
    const name = get("name");
    if (name.length < 2 || name.length > 90)
      throw new Error(`Row ${line}: the part name is missing or too long.`);
    const category = CATEGORY_IDS.find((id) =>
      [id, CATEGORIES[id].label.toLowerCase()].includes(get("category").toLowerCase()),
    );
    if (!category) throw new Error(`Row ${line}: there is no category "${get("category")}".`);
    const price = Number(get("price_paise").replace(/[₹,\s]/g, ""));
    if (!(price >= 1 && price <= 100000)) throw new Error(`Row ${line}: check the price.`);
    lines.push(line);
    return {
      sku: get("sku"),
      name,
      category,
      stock_qty: whole("stock_qty"),
      price_paise: Math.round(price * 100),
      ...(get("brand").length > 1 && { brand: get("brand").slice(0, 60) }),
      ...(get("min_stock") && { min_stock: whole("min_stock") }),
      ...(at("location") >= 0 && { location: get("location").slice(0, 40) }),
    };
  });
  return { rows, lines };
};

const show = (field: string, value: string | number) => {
  if (field === "price_paise") return rupees(Number(value));
  if (field === "category") return CATEGORIES[value as keyof typeof CATEGORIES].label;
  return value === "" ? "empty" : String(value);
};

export function ImportParts(props: {
  open: boolean;
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle className="text-lg">Upload a spreadsheet</DialogTitle>
          <DialogDescription>
            Download the list, change it in Excel or Google Sheets, save it as CSV and upload it
            here. Rows with no number are added as new parts.
          </DialogDescription>
        </DialogHeader>
        <Steps {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Steps(props: { onClose: () => void; onSaved: (count: number) => void }) {
  const [file, setFile] = useState<{ rows: ImportRow[]; lines: number[] } | null>(null);
  const [preview, setPreview] = useState<ImportResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const count = (kind: ImportResult["kind"]) =>
    preview?.filter((row) => row.kind === kind).length ?? 0;
  const problems = count("problem");
  const work = count("new") + count("changed");
  const listed = (preview ?? [])
    .map((row, index) => ({ ...row, line: file?.lines[index] }))
    .filter((row) => (problems ? row.kind === "problem" : row.kind !== "same"));

  return (
    <>
      <div className="scrollbar-thin min-h-0 overflow-y-auto px-6 py-5">
        <label className="relative flex h-20 items-center justify-center gap-3 rounded-xl bg-muted font-medium outline-1 -outline-offset-1 outline-input outline-dashed focus-within:ring-2 focus-within:ring-ring">
          <FileSpreadsheet className="size-5 text-muted-foreground" aria-hidden="true" />
          {preview ? "Choose another file" : "Choose a CSV file"}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              setPreview(null);
              void run(async () => {
                const text = await chosen.text();
                if (text.includes("\ufffd"))
                  throw new Error("Some letters can't be read. Save the file as CSV UTF-8.");
                const read = parse(text);
                const found = await importParts(read.rows, false);
                setFile(read);
                setPreview(found.rows);
              });
            }}
          />
        </label>
        {error && (
          <p role="alert" className="mt-4 text-destructive">
            {error}
          </p>
        )}
        {preview && (
          <div className="mt-5" aria-live="polite">
            <p className="font-medium">
              {problems
                ? `${problems} ${problems === 1 ? "row has" : "rows have"} a problem. Fix the file and choose it again. Nothing has been saved.`
                : work
                  ? `${count("changed")} to change, ${count("new")} to add, ${count("same")} stay the same.`
                  : "Everything in the file matches the list already."}
            </p>
            <ul className="mt-3 divide-y">
              {listed.slice(0, 100).map((row) => (
                <li key={row.line} className="flex gap-3 py-2.5">
                  <span className="w-8 shrink-0 text-right text-muted-foreground tabular-nums">
                    {row.line}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{row.name}</span>
                    <span
                      className={cn(
                        "text-[0.8125rem] text-muted-foreground tabular-nums",
                        row.problem && "text-destructive",
                      )}
                    >
                      {row.problem ??
                        (row.kind === "new"
                          ? "New part"
                          : row.changes
                              .map(
                                ({ field, old, new: next }) =>
                                  `${COLUMNS[field as keyof typeof COLUMNS]}: ${show(field, old)} to ${show(field, next)}`,
                              )
                              .join(", "))}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {listed.length > 100 && (
              <p className="pt-3 text-muted-foreground">And {listed.length - 100} more.</p>
            )}
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t px-6 py-3">
        <Button variant="outline" onClick={props.onClose}>
          Close
        </Button>
        <Button
          disabled={busy || !file || !work || problems > 0}
          onClick={() =>
            void run(async () => {
              const done = await importParts(file!.rows, true);
              // The list may have changed since the preview, so trust only what was saved.
              if (done.rows.some((row) => row.kind === "problem")) return setPreview(done.rows);
              props.onSaved(work);
            })
          }
        >
          {busy
            ? "Working"
            : work && !problems
              ? `Save ${work} ${work === 1 ? "part" : "parts"}`
              : "Save"}
        </Button>
      </div>
    </>
  );
}
