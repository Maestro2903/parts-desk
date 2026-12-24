import { AppShell } from "@/components/AppShell";

// The chat and every shop screen share this frame, so the sidebar stays put between them.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
