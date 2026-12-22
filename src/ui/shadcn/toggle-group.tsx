import type { ComponentProps } from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { cn } from "./cn.js";

// shadcn/ui's ToggleGroup as a segmented control: one choice of a few, with
// arrow-key movement between them. Restyled with ClawBack's tokens.

function ToggleGroup({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      className={cn("cb:inline-flex cb:items-center cb:gap-0.5 cb:rounded-ctl cb:border cb:border-line cb:p-0.5 cb:data-[disabled]:opacity-60", className)}
      {...props}
    />
  );
}

function ToggleGroupItem({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(
        "cb:focus-ring cb:inline-flex cb:items-center cb:justify-center cb:gap-1 cb:rounded-[7px] cb:px-2 cb:py-1 cb:text-xs cb:font-medium cb:whitespace-nowrap cb:text-muted cb:transition-colors",
        "cb:hover:text-strong cb:data-[state=on]:bg-subtle cb:data-[state=on]:text-strong cb:disabled:pointer-events-none",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
