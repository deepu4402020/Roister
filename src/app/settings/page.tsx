import { SidebarShell } from "@/components/SidebarShell";

export default function SettingsPage() {
  return (
    <SidebarShell>
      <h1 className="text-2xl font-semibold text-slate-900 mb-6">Settings</h1>
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs max-w-2xl space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Qualification Engine Configuration
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Roister uses Google Gemini for ICP prompt generation, batched Company Fit,
            and deduplicated Title Fit scoring, backed by Neon PostgreSQL.
          </p>
        </div>

        <div className="border-t border-slate-100 pt-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-500">LLM Model</span>
            <span className="font-mono text-slate-800">
              {process.env.GEMINI_MODEL || "gemini-2.5-flash"}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Database</span>
            <span className="font-mono text-slate-800">
              PostgreSQL (Neon + Drizzle ORM)
            </span>
          </div>
        </div>
      </div>
    </SidebarShell>
  );
}
