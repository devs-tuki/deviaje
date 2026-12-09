import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh flex flex-col">
      <header className="px-5 sm:px-8 py-5">
        <Link href="/" className="inline-block">
          <Logo />
        </Link>
      </header>
      <main className="flex-1 px-5 pb-16 flex justify-center">
        <div className="w-full max-w-[460px] pt-4 sm:pt-10">{children}</div>
      </main>
    </div>
  );
}
