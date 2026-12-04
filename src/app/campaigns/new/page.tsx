"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Upload, FileText, FileSpreadsheet, Loader2 } from "lucide-react";
import { SidebarShell } from "@/components/SidebarShell";

export default function CreateCampaignPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [icpFile, setIcpFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a campaign name.");
      return;
    }
    if (!csvFile) {
      setError("Please upload a leads CSV file.");
      return;
    }
    if (!icpFile) {
      setError("Please upload an ICP PDF file.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("name", name.trim());
      formData.append("csvFile", csvFile);
      formData.append("icpFile", icpFile);

      const res = await fetch("/api/campaigns", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create campaign");
      }

      router.push(`/campaigns/${data.campaign.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create campaign");
      setSubmitting(false);
    }
  }

  return (
    <SidebarShell>
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-semibold text-slate-900 mb-6">
          Create Campaign
        </h1>

        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-6"
        >
          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="campaign-name"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Campaign Name
            </label>
            <input
              id="campaign-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Honeybadger - Tech Companies"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              disabled={submitting}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Upload Leads CSV
            </label>
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-xl p-6 cursor-pointer bg-slate-50/50 hover:bg-blue-50/30 transition-colors">
              {csvFile ? (
                <div className="flex items-center gap-2 text-sm text-slate-800 font-medium">
                  <FileSpreadsheet className="w-5 h-5 text-blue-600" />
                  <span>{csvFile.name}</span>
                  <span className="text-xs text-slate-500">
                    ({(csvFile.size / 1024).toFixed(1)} KB)
                  </span>
                </div>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-400 mb-2" />
                  <p className="text-sm text-slate-600">
                    Drag and drop your CSV here, or{" "}
                    <span className="text-blue-600 font-medium">choose file</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    CSV (supports thousands of rows)
                  </p>
                </>
              )}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                disabled={submitting}
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Upload ICP (PDF)
            </label>
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-xl p-6 cursor-pointer bg-slate-50/50 hover:bg-blue-50/30 transition-colors">
              {icpFile ? (
                <div className="flex items-center gap-2 text-sm text-slate-800 font-medium">
                  <FileText className="w-5 h-5 text-blue-600" />
                  <span>{icpFile.name}</span>
                  <span className="text-xs text-slate-500">
                    ({(icpFile.size / 1024).toFixed(1)} KB)
                  </span>
                </div>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-400 mb-2" />
                  <p className="text-sm text-slate-600">
                    Drag and drop your ICP here, or{" "}
                    <span className="text-blue-600 font-medium">choose file</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    PDF (ICP / Targeting Definition)
                  </p>
                </>
              )}
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                disabled={submitting}
                onChange={(e) => setIcpFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Link
              href="/"
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium shadow-xs transition-colors"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting ? "Importing & Generating Prompts..." : "Create Campaign"}
            </button>
          </div>
        </form>
      </div>
    </SidebarShell>
  );
}
