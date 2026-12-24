import {
  ChartNoAxesColumn,
  Inbox,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  Package,
  PanelLeft,
} from "lucide-react";
import { toggleSidebar } from "@/components/AppShell";
import { useTheme } from "next-themes";
import { CATEGORIES } from "@/components/categories";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { rupees, type Part } from "@/lib/api";

export function CommandMenu(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parts: Part[];
  signedIn: boolean;
  onAccount: () => void;
  go: (href: string) => void;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const run = (action: () => void) => () => {
    props.onOpenChange(false);
    action();
  };
  const pages = [
    { label: "Orders", icon: Inbox, href: "/shop" },
    { label: "Overview", icon: ChartNoAxesColumn, href: "/shop/overview" },
    { label: "Stock", icon: Package, href: "/shop/stock" },
    { label: "Customer chat", icon: MessageCircle, href: "/chat" },
  ];
  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Go to"
      description="Search pages, actions and parts"
      showCloseButton={false}
      className="top-[18%] max-w-[calc(100%-1.5rem)] translate-y-0 sm:max-w-xl"
    >
      <CommandInput placeholder="Go to a page or a part" />
      <CommandList className="max-h-96 p-1.5">
        <CommandEmpty>Nothing matches that.</CommandEmpty>
        <CommandGroup heading="Pages">
          {pages.map((page) => (
            <CommandItem
              key={page.href}
              value={page.label}
              onSelect={run(() => props.go(page.href))}
            >
              <page.icon aria-hidden="true" />
              {page.label}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Actions">
          <CommandItem
            value="Switch light dark theme"
            onSelect={run(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}
          >
            <Moon aria-hidden="true" />
            Switch to {resolvedTheme === "dark" ? "light" : "dark"}
          </CommandItem>
          <CommandItem
            value="Show hide sidebar labels"
            onSelect={run(toggleSidebar)}
            className="max-lg:hidden"
          >
            <PanelLeft aria-hidden="true" />
            Show or hide the sidebar labels
            <CommandShortcut className="tracking-normal">⌘B</CommandShortcut>
          </CommandItem>
          <CommandItem value="Staff sign in sign out" onSelect={run(props.onAccount)}>
            {props.signedIn ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
            {props.signedIn ? "Sign out" : "Staff sign in"}
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Parts">
          {props.parts.map((part) => {
            const Icon = CATEGORIES[part.category].icon;
            return (
              <CommandItem
                key={part.id}
                value={`${part.name} ${part.sku}`}
                onSelect={run(() => props.go(`/shop/stock?part=${part.id}`))}
              >
                <Icon aria-hidden="true" />
                {part.name}
                <span className="ml-auto text-muted-foreground tabular-nums">
                  {rupees(part.price_paise)}
                </span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
