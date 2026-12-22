import type { ComponentProps } from "react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { cn, PORTAL_ROOT } from "./cn.js";

// shadcn/ui's Sheet (new-york style): a dialog that slides in from an edge.
// ClawBack's detail drawer uses the right-hand side.

const OVERLAY =
  "cb:fixed cb:inset-0 cb:z-[1000] cb:bg-scrim cb:backdrop-blur-[2px] cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:fade-out-0 cb:data-[state=open]:fade-in-0";

function Sheet(props: ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetClose(props: ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetContent({
  className,
  children,
  side = "right",
  ...props
}: ComponentProps<typeof SheetPrimitive.Content> & { side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay data-slot="sheet-overlay" className={cn(PORTAL_ROOT, OVERLAY)} />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          PORTAL_ROOT,
          "cb:fixed cb:z-[1000] cb:flex cb:flex-col cb:bg-background cb:text-ink cb:shadow-pop cb:outline-none cb:ease-[cubic-bezier(0.2,0.8,0.2,1)] cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:duration-200 cb:data-[state=open]:duration-300",
          side === "right" && "cb:inset-y-0 cb:right-0 cb:h-dvh cb:w-full cb:border-l cb:border-line cb:sm:max-w-[520px] cb:data-[state=closed]:slide-out-to-right cb:data-[state=open]:slide-in-from-right",
          side === "left" && "cb:inset-y-0 cb:left-0 cb:h-dvh cb:w-full cb:border-r cb:border-line cb:sm:max-w-[520px] cb:data-[state=closed]:slide-out-to-left cb:data-[state=open]:slide-in-from-left",
          side === "top" && "cb:inset-x-0 cb:top-0 cb:h-auto cb:border-b cb:border-line cb:data-[state=closed]:slide-out-to-top cb:data-[state=open]:slide-in-from-top",
          side === "bottom" && "cb:inset-x-0 cb:bottom-0 cb:h-auto cb:border-t cb:border-line cb:data-[state=closed]:slide-out-to-bottom cb:data-[state=open]:slide-in-from-bottom",
          className,
        )}
        {...props}
      >
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetTitle({ className, ...props }: ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("cb:text-lg cb:font-semibold cb:text-foreground", className)} {...props} />;
}

function SheetDescription({ className, ...props }: ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn("cb:text-[13px] cb:text-muted-foreground", className)} {...props} />;
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle };
