"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, type ReactNode } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";

type MobileDrawerProps = {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function MobileDrawer({ open, onClose, children }: MobileDrawerProps) {
  const pick = useLocalePick();
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnResize = () => { if (desktop.matches) onClose(); };
    desktop.addEventListener("change", closeOnResize);
    return () => desktop.removeEventListener("change", closeOnResize);
  }, [open, onClose]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-[85vw] max-w-80 outline-none"
          aria-describedby={undefined} onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("app-menu-trigger")?.focus();
          }}>
          <Dialog.Title className="sr-only">{pick("Gezinme", "Navigation")}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
