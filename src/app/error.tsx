"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { Brand } from "@/components/shell/Brand";
import { useFallbackPick } from "@/components/shell/use-fallback-locale";
import { Button } from "@/components/ui/Button";

type ErrorPageProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function GlobalError({ error, reset }: ErrorPageProps) {
  const pick = useFallbackPick();
  const router = useRouter();

  function goToDashboard(): void {
    startTransition(() => {
      router.push("/dashboard");
      reset();
    });
  }

  useEffect(() => {
    if (typeof console !== "undefined") {
      console.error(error);
    }
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-8 py-12">
      <section className="max-w-lg text-center">
        <div className="mb-8 flex justify-center">
          <Brand size="sm" />
        </div>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-err">
          {pick("Beklenmedik hata", "Unexpected error")}
        </p>
        <h1 className="mb-3 font-serif text-[28px] font-normal leading-[1.15] tracking-[-0.015em] text-ink">
          {pick("Bir şeyler ters gitti", "Something went wrong")}
        </h1>
        <p className="mb-4 text-[14px] text-ink-3">
          {pick(
            "Bu işlem sırasında bir hata oluştu. Ayrıntıları geliştirici konsolunda görebilirsin.",
            "Something failed during this action. The details are in the developer console.",
          )}
        </p>
        {error.digest ? (
          <p className="mb-8 font-mono text-[12px] text-ink-4">
            digest: {error.digest}
          </p>
        ) : null}
        <div className="flex items-center justify-center gap-2">
          <Button variant="primary" onClick={() => reset()}>
            {pick("Tekrar dene", "Try again")}
          </Button>
          <Button onClick={goToDashboard}>
            {pick("Panoya dön", "Back to dashboard")}
          </Button>
        </div>
      </section>
    </main>
  );
}
