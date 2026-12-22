import type { ComponentProps } from "react";
import { AlertDialog as AlertDialogPrimitive, Dialog as DialogPrimitive } from "radix-ui";
import { cn, PORTAL_ROOT } from "./cn.js";

// shadcn/ui's Dialog and AlertDialog (new-york style), with ClawBack's tokens.
// The alert dialog asks before the demo throws work away; it stands in for the
// browser's confirm(), which looks out of place and can be blocked in a host.

const OVERLAY =
  "cb:fixed cb:inset-0 cb:z-[1000] cb:bg-scrim cb:backdrop-blur-[2px] cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:fade-out-0 cb:data-[state=open]:fade-in-0";

const PANEL =
  "cb:fixed cb:top-1/2 cb:left-1/2 cb:z-[1000] cb:w-[calc(100vw-24px)] cb:-translate-x-1/2 cb:-translate-y-1/2 cb:rounded-card cb:border cb:border-line cb:bg-background cb:text-ink cb:shadow-pop cb:outline-none cb:duration-200 " +
  "cb:data-[state=open]:animate-in cb:data-[state=closed]:animate-out cb:data-[state=closed]:fade-out-0 cb:data-[state=open]:fade-in-0 cb:data-[state=closed]:zoom-out-95 cb:data-[state=open]:zoom-in-95";

function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogContent({ className, children, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="dialog-overlay" className={cn(PORTAL_ROOT, OVERLAY)} />
      <DialogPrimitive.Content data-slot="dialog-content" className={cn(PORTAL_ROOT, PANEL, "cb:max-w-lg", className)} {...props}>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("cb:text-lg cb:font-semibold cb:text-foreground", className)} {...props} />;
}

function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn("cb:text-[13px] cb:text-muted-foreground", className)} {...props} />;
}

function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

function AlertDialogTrigger(props: ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

function AlertDialogContent({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay data-slot="alert-dialog-overlay" className={cn(PORTAL_ROOT, OVERLAY)} />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(PORTAL_ROOT, PANEL, "cb:flex cb:max-w-md cb:flex-col cb:gap-4 cb:p-5", className)}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogTitle({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title data-slot="alert-dialog-title" className={cn("cb:text-base cb:font-semibold cb:text-foreground", className)} {...props} />;
}

function AlertDialogDescription({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return <AlertDialogPrimitive.Description data-slot="alert-dialog-description" className={cn("cb:text-[13px] cb:text-muted-foreground", className)} {...props} />;
}

function AlertDialogAction({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Action>) {
  return <AlertDialogPrimitive.Action data-slot="alert-dialog-action" className={cn("cb:btn cb:btn-primary cb:focus-ring", className)} {...props} />;
}

function AlertDialogCancel({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return <AlertDialogPrimitive.Cancel data-slot="alert-dialog-cancel" className={cn("cb:btn cb:btn-quiet cb:focus-ring", className)} {...props} />;
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
};
