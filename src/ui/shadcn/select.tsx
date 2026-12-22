import type { ComponentProps } from "react";
import { Select as SelectPrimitive } from "radix-ui";
import { Icon } from "../bits.js";
import { cn, PORTAL_ROOT } from "./cn.js";

// shadcn/ui's Select (new-york style), with ClawBack's tokens and icons.
// The list opens below its trigger like a dropdown ("popper"), rather than
// over it, and is portaled to <body> with `cb-root` so it keeps the theme.

function Select(props: ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />;
}

function SelectGroup(props: ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue(props: ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger> & { size?: "sm" | "default" }) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "cb:group/trigger cb:flex cb:w-fit cb:min-w-0 cb:items-center cb:justify-between cb:gap-2 cb:rounded-ctl cb:border cb:border-input cb:bg-popover cb:px-2.5 cb:text-[13px] cb:font-medium cb:whitespace-nowrap cb:text-foreground cb:shadow-card cb:transition-[color,background-color,border-color,box-shadow] cb:outline-none",
        "cb:hover:bg-accent cb:focus-visible:border-ring cb:focus-visible:ring-[3px] cb:focus-visible:ring-ring/35 cb:data-[state=open]:border-ring",
        "cb:disabled:cursor-not-allowed cb:disabled:opacity-50 cb:data-[placeholder]:text-muted-foreground cb:data-[size=default]:h-8 cb:data-[size=sm]:h-7",
        "cb:*:data-[slot=select-value]:flex cb:*:data-[slot=select-value]:min-w-0 cb:*:data-[slot=select-value]:items-center cb:*:data-[slot=select-value]:gap-2 cb:*:data-[slot=select-value]:truncate",
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon className="cb:text-muted-foreground cb:transition-transform cb:duration-150 cb:group-data-[state=open]/trigger:rotate-180">
        <Icon name="chevronDown" size={14} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function SelectContent({
  className,
  children,
  position = "popper",
  align = "start",
  sideOffset = 6,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        className={cn(
          PORTAL_ROOT,
          "cb:relative cb:z-[1100] cb:max-h-(--radix-select-content-available-height) cb:min-w-[10rem] cb:origin-(--radix-select-content-transform-origin) cb:overflow-x-hidden cb:overflow-y-auto cb:rounded-ctl cb:border cb:border-line cb:bg-popover cb:text-popover-foreground cb:shadow-pop",
          "cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:fade-out-0 cb:data-[state=open]:fade-in-0 cb:data-[state=closed]:zoom-out-95 cb:data-[state=open]:zoom-in-95",
          "cb:data-[side=bottom]:slide-in-from-top-2 cb:data-[side=left]:slide-in-from-right-2 cb:data-[side=right]:slide-in-from-left-2 cb:data-[side=top]:slide-in-from-bottom-2",
          className,
        )}
        position={position}
        align={align}
        sideOffset={position === "popper" ? sideOffset : undefined}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          className={cn(
            "cb:p-1",
            position === "popper" && "cb:h-[var(--radix-select-trigger-height)] cb:w-full cb:min-w-[var(--radix-select-trigger-width)] cb:scroll-my-1",
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

function SelectLabel({ className, ...props }: ComponentProps<typeof SelectPrimitive.Label>) {
  return <SelectPrimitive.Label data-slot="select-label" className={cn("cb:px-2 cb:py-1.5 cb:text-xs cb:font-medium cb:text-muted-foreground", className)} {...props} />;
}

function SelectItem({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "cb:relative cb:flex cb:w-full cb:cursor-default cb:items-center cb:gap-2 cb:rounded-[7px] cb:py-1.5 cb:pr-8 cb:pl-2 cb:text-[13px] cb:text-ink cb:outline-hidden cb:select-none",
        "cb:focus:bg-accent cb:focus:text-accent-foreground cb:data-[state=checked]:font-semibold cb:data-[state=checked]:text-foreground cb:data-[disabled]:pointer-events-none cb:data-[disabled]:opacity-50",
        "cb:*:[span]:last:flex cb:*:[span]:last:items-center cb:*:[span]:last:gap-2",
        className,
      )}
      {...props}
    >
      <span className="cb:absolute cb:right-2 cb:flex cb:size-3.5 cb:items-center cb:justify-center">
        <SelectPrimitive.ItemIndicator>
          <Icon name="check" size={14} className="cb:text-claw" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
}

function SelectSeparator({ className, ...props }: ComponentProps<typeof SelectPrimitive.Separator>) {
  return <SelectPrimitive.Separator data-slot="select-separator" className={cn("cb:pointer-events-none cb:-mx-1 cb:my-1 cb:h-px cb:bg-line", className)} {...props} />;
}

function SelectScrollUpButton({ className, ...props }: ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton data-slot="select-scroll-up-button" className={cn("cb:flex cb:cursor-default cb:items-center cb:justify-center cb:py-1 cb:text-muted-foreground", className)} {...props}>
      <Icon name="chevronUp" size={14} />
    </SelectPrimitive.ScrollUpButton>
  );
}

function SelectScrollDownButton({ className, ...props }: ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton data-slot="select-scroll-down-button" className={cn("cb:flex cb:cursor-default cb:items-center cb:justify-center cb:py-1 cb:text-muted-foreground", className)} {...props}>
      <Icon name="chevronDown" size={14} />
    </SelectPrimitive.ScrollDownButton>
  );
}

export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue };
