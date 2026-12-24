"use client";

import { useRows } from "@/lib/rows";
import { cn } from "cn";
import { Copy, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PanelLoading } from "@/components/Loading";
import { PageBar } from "@/components/PageBar";
import { LoginId } from "@/components/shop/AccountPage";
import { field } from "@/components/shop/PartForm";
import { ROLES } from "@/components/shop/roles";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  addPerson,
  changePerson,
  loadTeam,
  newPassword,
  when,
  type NewPassword,
  type Person,
} from "@/lib/api";

const says = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Who can sign in and what each of them may do. */
export function TeamPage() {
  const rows = useRows();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [editing, setEditing] = useState<Person | "new" | null>(null);
  const [made, setMade] = useState<NewPassword | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPeople(await loadTeam());
    } catch (problem) {
      setError(says(problem));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (problem) {
      toast.error(says(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageBar title="Team">
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus aria-hidden="true" />
          Add person
        </Button>
      </PageBar>
      <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <p className="mb-6 text-muted-foreground">
            Everyone signs in with their own login ID and password, so an order's history shows who
            did what. Their role decides what they can open and change.
          </p>
          {error && (
            <div role="alert" className="space-y-3">
              <p>{error}</p>
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          )}
          {!people ? (
            !error && <PanelLoading label="Loading the team" />
          ) : people.length === 0 ? (
            <p className="font-medium">Only you can sign in so far.</p>
          ) : (
            <ul ref={rows} className="divide-y rounded-xl shadow-card">
              {people.map((person) => (
                <li
                  key={person.id}
                  className="flex flex-wrap items-center gap-2 px-4 py-3 max-sm:[&>button]:flex-1"
                >
                  <div className="mr-auto min-w-0 max-sm:basis-full">
                    <p className="font-medium wrap-anywhere">
                      {person.name}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {ROLES[person.role].label}
                      </span>
                    </p>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {person.login ? `ID ${person.login}. ` : "No login ID yet. "}
                      {!person.active
                        ? "Can't sign in."
                        : !person.ready
                          ? "Needs a password."
                          : person.last_seen
                            ? `Last here ${when(person.last_seen)}.`
                            : "Hasn't signed in yet."}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Edit ${person.name}`}
                    onClick={() => setEditing(person)}
                  >
                    Edit
                  </Button>
                  {person.active && person.login && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`New password for ${person.name}`}
                      onClick={() => {
                        const sure = `Make a new password for ${person.name}? They are signed out at once.`;
                        if (window.confirm(sure))
                          void act(async () => setMade(await newPassword(person.id)));
                      }}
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
                        await changePerson(person.id, { active: !person.active });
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

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {editing === "new" || !editing ? "Add a person" : `Edit ${editing.name}`}
            </DialogTitle>
            <DialogDescription>
              {editing === "new"
                ? "You get a password to pass on. They can change it after signing in."
                : "Their password stays the same. A new role counts right away."}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <Form
              person={editing === "new" ? null : editing}
              onSaved={(fresh) => {
                setEditing(null);
                if (fresh) setMade(fresh);
                else toast.success("Saved");
                void load();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={made !== null} onOpenChange={(open) => !open && setMade(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Sign-in for {made?.name}</DialogTitle>
            <DialogDescription>
              Pass both on now. The password isn't shown again, but you can always make a new one.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 rounded-lg bg-muted px-4 py-3">
            <dt className="text-muted-foreground">Login ID</dt>
            <dd>
              <code className="font-mono text-base break-all">{made?.login}</code>
            </dd>
            <dt className="text-muted-foreground">Password</dt>
            <dd>
              <code className="font-mono text-base break-all">{made?.password}</code>
            </dd>
          </dl>
          <Button
            variant="outline"
            className="h-10"
            onClick={() =>
              void navigator.clipboard
                .writeText(
                  `Sign in at ${location.origin}/login\nLogin ID: ${made?.login}\nPassword: ${made?.password}`,
                )
                .then(
                  () => toast.success("Copied"),
                  () => toast.error("Couldn't copy. Select them and copy."),
                )
            }
          >
            <Copy aria-hidden="true" />
            Copy both
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Form(props: { person: Person | null; onSaved: (fresh: NewPassword | null) => void }) {
  const { person } = props;
  const [role, setRole] = useState<Person["role"]>(person?.role ?? "counter");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const to = {
          name: String(form.get("name")).trim(),
          login: String(form.get("login")).trim(),
          role,
        };
        setBusy(true);
        setError(null);
        try {
          if (person) {
            await changePerson(person.id, to);
            props.onSaved(null);
          } else props.onSaved(await addPerson(to));
        } catch (problem) {
          setError(says(problem));
          setBusy(false);
        }
      }}
    >
      <label className="grid gap-1.5 font-medium">
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={40}
          autoComplete="off"
          defaultValue={person?.name}
          className={field}
        />
      </label>
      <LoginId value={person?.login ?? undefined} />
      <fieldset>
        <legend className="mb-1.5 font-medium">Role</legend>
        <div className="divide-y overflow-hidden rounded-lg shadow-control">
          {(["counter", "stock", "manager"] as const).map((id) => (
            <label
              key={id}
              className={cn(
                "flex cursor-pointer gap-3 px-3.5 py-2.5 transition-colors hover:bg-accent has-focus-visible:bg-accent",
                role === id && "bg-accent",
              )}
            >
              <input
                type="radio"
                name="role"
                value={id}
                checked={role === id}
                onChange={() => setRole(id)}
                className="mt-1 size-4 shrink-0 accent-foreground"
              />
              <span>
                <span className="block font-medium">{ROLES[id].label}</span>
                <span className="text-[0.8125rem] text-muted-foreground">{ROLES[id].does}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {person ? "Save" : "Add person"}
      </Button>
    </form>
  );
}
