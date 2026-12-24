"use client";

import { Copy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageBar } from "@/components/PageBar";
import { field } from "@/components/shop/PartForm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addPerson,
  changePerson,
  loadTeam,
  renamePerson,
  when,
  type NewPassword,
  type Person,
} from "@/lib/api";

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Who can sign in, each with their own password. */
export function TeamPage() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [name, setName] = useState("");
  const [made, setMade] = useState<NewPassword | null>(null);
  const [renaming, setRenaming] = useState<Person | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPeople(await loadTeam());
    } catch (problem) {
      setError(says(problem));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
    } catch (problem) {
      setError(says(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageBar title="Team" />
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <p className="text-muted-foreground">
            Give each person their own password, so an order's history shows who did what. They can
            do everything except change this page and Bill setup.
          </p>
          <form
            className="mt-5 flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                setMade(await addPerson(name.trim()));
                setName("");
              });
            }}
          >
            <label className="grid flex-1 gap-1.5 font-medium">
              Name
              <input
                value={name}
                required
                minLength={2}
                maxLength={40}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
                className={field}
              />
            </label>
            <Button type="submit" disabled={busy} className="h-10">
              Add person
            </Button>
          </form>
          {error && (
            <p role="alert" className="mt-3 text-destructive">
              {error}
            </p>
          )}
          {!people ? (
            !error && <Skeleton className="mt-6 h-28" />
          ) : people.length === 0 ? (
            <p className="mt-8 font-medium">Only the owner can sign in so far.</p>
          ) : (
            <ul className="mt-6 divide-y rounded-xl shadow-card">
              {people.map((person) => (
                <li
                  key={person.id}
                  className="flex flex-wrap items-center gap-2 px-4 py-3 max-sm:[&>button]:flex-1"
                >
                  <div className="mr-auto min-w-0 max-sm:basis-full">
                    <p className="font-medium wrap-anywhere">{person.name}</p>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {!person.active
                        ? "Can't sign in"
                        : person.last_seen
                          ? `Last here ${when(person.last_seen)}`
                          : "Hasn't signed in yet"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Rename ${person.name}`}
                    onClick={() => setRenaming(person)}
                  >
                    Rename
                  </Button>
                  {person.active && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`New password for ${person.name}`}
                      onClick={() => void act(async () => setMade(await changePerson(person.id)))}
                    >
                      New password
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={`${person.active ? "Turn off" : "Turn on"} ${person.name}`}
                    onClick={() =>
                      void act(async () => {
                        await changePerson(person.id, !person.active);
                        toast(
                          person.active
                            ? `${person.name} is signed out everywhere`
                            : `${person.name} can sign in again`,
                        );
                      })
                    }
                  >
                    {person.active ? "Turn off" : "Turn on"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Rename {renaming?.name}</DialogTitle>
            <DialogDescription>
              Their password stays the same. Past orders show the new name too.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const to = String(new FormData(event.currentTarget).get("name")).trim();
              const person = renaming!;
              setRenaming(null);
              void act(async () => void (await renamePerson(person.id, to)));
            }}
          >
            <label className="grid flex-1 gap-1.5 font-medium">
              New name
              <input
                name="name"
                required
                minLength={2}
                maxLength={40}
                autoComplete="off"
                defaultValue={renaming?.name}
                className={field}
              />
            </label>
            <Button type="submit" className="h-10">
              Save
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={made !== null} onOpenChange={(open) => !open && setMade(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Password for {made?.name}</DialogTitle>
            <DialogDescription>
              Copy it now. It isn't shown again, but you can always make a new one.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg bg-muted p-1.5 pl-3">
            <code className="min-w-0 flex-1 font-mono text-base break-all">{made?.password}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(made?.password ?? "").then(
                  () => toast.success("Copied"),
                  () => toast.error("Couldn't copy. Select it and copy it."),
                )
              }
            >
              <Copy aria-hidden="true" />
              Copy
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
