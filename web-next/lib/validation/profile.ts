import { z } from "zod";
import { THEMES } from "@/lib/tokens";

const CATALOG_VIEWS = ["table", "card"] as const;
const MARKET_SCAN_VIEWS = ["table", "map"] as const;

export const profileSchema = z.object({
  display_name: z.string().trim().min(1, "Enter a display name").max(80),
  theme: z.enum(THEMES),
  home_dispensary_id: z
    .string()
    .uuid("Invalid dispensary")
    .nullable()
    .or(z.literal("").transform(() => null)),
  catalog_default_view: z.enum(CATALOG_VIEWS).default("table"),
  market_scan_default_view: z.enum(MARKET_SCAN_VIEWS).default("table"),
});

export type ProfileInput = z.infer<typeof profileSchema>;
