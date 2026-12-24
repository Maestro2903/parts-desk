import {
  BatteryCharging,
  Bike,
  Cable,
  CircleDot,
  Cog,
  Disc3,
  Droplet,
  Link2,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { Category } from "@/lib/api";

export const CATEGORIES: Record<Category, { label: string; icon: LucideIcon }> = {
  brakes: { label: "Brakes", icon: Disc3 },
  engine: { label: "Engine", icon: Cog },
  drive: { label: "Chain and belt", icon: Link2 },
  cables: { label: "Cables", icon: Cable },
  filters: { label: "Filters", icon: Wind },
  electrical: { label: "Electrical", icon: BatteryCharging },
  oils: { label: "Oils", icon: Droplet },
  tyres: { label: "Tyres", icon: CircleDot },
  body: { label: "Body", icon: Bike },
};
export const CATEGORY_IDS = Object.keys(CATEGORIES) as Category[];
