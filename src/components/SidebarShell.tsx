"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderKanban, Settings } from "lucide-react";

function SidebarNav() {
  const pathname = usePathname();
  const isSettings = pathname.startsWith("/settings");

  return (
    <nav className="p-3 space-y-1 flex-1">
      <Link
        href="/"
        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
          !isSettings
            ? "bg-blue-50 text-blue-600"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        <FolderKanban className="w-4 h-4" />
        Campaigns
      </Link>
      <Link
        href="/settings"
        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
          isSettings
            ? "bg-blue-50 text-blue-600"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        <Settings className="w-4 h-4" />
        Settings
      </Link>
    </nav>
  );
}

export function SidebarShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="w-56 shrink-0 border-r border-slate-200 bg-white flex flex-col">
        <div className="h-16 px-5 flex items-center border-b border-slate-100">
          <Link
            href="/"
            className="text-xl font-bold tracking-tight text-slate-900"
          >
            roister
          </Link>
        </div>

        <Suspense
          fallback={
            <nav className="p-3 space-y-1 flex-1">
              <div className="h-9 rounded-lg bg-slate-100" />
              <div className="h-9 rounded-lg bg-slate-100" />
            </nav>
          }
        >
          <SidebarNav />
        </Suspense>
      </aside>

      <main className="flex-1 min-w-0">
        <div className="max-w-6xl mx-auto px-6 py-8">{children}</div>
      </main>
    </div>
  );
}
