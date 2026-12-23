"use client";

import Link from "next/link";
import { Brand } from "@/components/shell/Brand";
import { useFallbackPick } from "@/components/shell/use-fallback-locale";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  const pick = useFallbackPick();
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-8 py-12">
      <section className="max-w-md text-center">
        <div className="mb-8 flex justify-center">
          <Brand size="sm" />
        </div>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
          404
        </p>
        <h1 className="mb-3 font-serif text-[32px] font-normal leading-[1.1] tracking-[-0.015em] text-ink">
          {pick("Sayfa bulunamadı", "Page not found")}
        </h1>
        <p className="mb-8 text-[14px] text-ink-3">
          {pick(
            "Aradığın sayfa ya taşındı ya da hiç var olmadı. Biz bu ikincisine bahse girerdik.",
            "The page you're after either moved or never existed. Our money is on the second.",
          )}
        </p>
        <div className="flex items-center justify-center gap-2">
          <Link href="/dashboard">
            <Button variant="primary">{pick("Panoya dön", "Back to dashboard")}</Button>
          </Link>
          <Link href="/">
            <Button>{pick("Ana sayfa", "Home")}</Button>
          </Link>
        </div>
      </section>
    </main>
  );
}
