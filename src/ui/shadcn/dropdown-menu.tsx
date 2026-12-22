import type { ComponentProps } from "react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import { Icon } from "../bits.js";
import { cn, PORTAL_ROOT } from "./cn.js";

// shadcn/ui's DropdownMenu (new-york style), with ClawBack's tokens and icons.

const MENU_SURFACE =
  "cb:z-[1100] cb:min-w-[10rem] cb:overflow-x-hidden cb:overflow-y-auto cb:rounded-ctl cb:border cb:border-line cb:bg-popover cb:p-1 cb:text-popover-foreground cb:shadow-pop " +
  "cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:fade-out-0 cb:data-[state=open]:fade-in-0 cb:data-[state=closed]:zoom-out-95 cb:data-[state=open]:zoom-in-95 " +
  "cb:data-[side=bottom]:slide-in-from-top-2 cb:data-[side=left]:slide-in-from-right-2 cb:data-[side=right]:slide-in-from-left-2 cb:data-[side=top]:slide-in-from-bottom-2";

const ITEM =
  "cb:relative cb:flex cb:cursor-default cb:items-center cb:gap-2 cb:rounded-[7px] cb:px-2 cb:py-1.5 cb:text-[13px] cb:text-ink cb:outline-hidden cb:select-none " +
  "cb:focus:bg-accent cb:focus:text-accent-foreground cb:data-[disabled]:pointer-events-none cb:data-[disabled]:opacity-50 cb:[&_svg]:shrink-0";

function DropdownMenu(props: ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger(props: ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

function DropdownMenuContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        className={cn(
          PORTAL_ROOT,
          MENU_SURFACE,
          "cb:max-h-(--radix-dropdown-menu-content-available-height) cb:origin-(--radix-dropdown-menu-content-transform-origin)",
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuGroup(props: ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Item> & { inset?: boolean; variant?: "default" | "destructive" }) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        ITEM,
        "cb:data-[inset]:pl-8 cb:data-[variant=destructive]:text-destructive cb:data-[variant=destructive]:focus:bg-danger-subtle cb:data-[variant=destructive]:focus:text-destructive cb:data-[variant=destructive]:[&_svg]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuRadioGroup(props: ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>) {
  return <DropdownMenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(ITEM, "cb:pr-8 cb:data-[state=checked]:font-semibold cb:data-[state=checked]:text-foreground", className)}
      {...props}
    >
      {children}
      <span className="cb:pointer-events-none cb:absolute cb:right-2 cb:flex cb:size-3.5 cb:items-center cb:justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <Icon name="check" size={14} className="cb:text-claw" />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
    </DropdownMenuPrimitive.RadioItem>
  );
}

function DropdownMenuLabel({ className, inset, ...props }: ComponentProps<typeof DropdownMenuPrimitive.Label> & { inset?: boolean }) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn("cb:px-2 cb:py-1.5 cb:text-xs cb:font-medium cb:text-muted-foreground cb:data-[inset]:pl-8", className)}
      {...props}
    />
  );
}

function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return <DropdownMenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn("cb:-mx-1 cb:my-1 cb:h-px cb:bg-line", className)} {...props} />;
}

function DropdownMenuSub(props: ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  return <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" {...props} />;
}

function DropdownMenuSubTrigger({ className, inset, children, ...props }: ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & { inset?: boolean }) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(ITEM, "cb:data-[inset]:pl-8 cb:data-[state=open]:bg-accent cb:data-[state=open]:text-accent-foreground", className)}
      {...props}
    >
      {children}
      <Icon name="chevronRight" size={14} className="cb:ml-auto cb:text-muted-foreground" />
    </DropdownMenuPrimitive.SubTrigger>
  );
}

function DropdownMenuSubContent({ className, ...props }: ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.SubContent
        data-slot="dropdown-menu-sub-content"
        className={cn(PORTAL_ROOT, MENU_SURFACE, "cb:origin-(--radix-dropdown-menu-content-transform-origin)", className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};
