import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// shadcn/ui's `cn` helper, taught ClawBack's `cb:` prefix and theme names, so
// a className passed to a component replaces the default it conflicts with.

const merge = extendTailwindMerge({
  prefix: "cb",
  extend: {
    theme: {
      radius: ["ctl", "card"],
      shadow: ["card", "pop"],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}

/**
 * Menus, dialogs and panels render in a portal on <body>, outside the page.
 * `cb-root` gives them ClawBack's accent colours and scoped resets there.
 */
export const PORTAL_ROOT = "cb-root";
