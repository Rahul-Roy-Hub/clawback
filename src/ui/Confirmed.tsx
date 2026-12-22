import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./shadcn/dialog.js";
import { cn } from "./shadcn/cn.js";

/** A button that asks first, because what it does can't be undone. */
export function Confirmed({
  title,
  body,
  action,
  disabled,
  onConfirm,
  quiet = true,
  className,
  children,
}: {
  title: string;
  body: string;
  action: string;
  disabled?: boolean;
  onConfirm: () => void;
  quiet?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger className={cn("cb:btn cb:focus-ring", quiet && "cb:btn-quiet", className)} disabled={disabled}>
        {children}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="cb:flex cb:flex-col cb:gap-1.5">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </div>
        <div className="cb:flex cb:flex-wrap cb:justify-end cb:gap-2">
          <AlertDialogCancel>Not now</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{action}</AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
