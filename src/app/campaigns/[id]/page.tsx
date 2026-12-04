"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Search,
} from "lucide-react";
import { SidebarShell } from "@/components/SidebarShell";

interface CampaignDetail {
  id: string;
  name: string;
  status: string;
  currentStep: string;
  progressPercent: number;
  errorMessage: string | null;
  csvFilename: string | null;
  icpFilename: string | null;
  icpText: string | null;
  companyFitPrompt: string | null;
  titleFitPrompt: string | null;
  totalImported: number;
  parseErrors: number;
  droppedBlankEmail: number;
  droppedMalformedEmail: number;
  droppedDuplicateEmail: number;
  remainingAfterPreprocessing: number;
  companyFitCount: number;
  companyNoFitCount: number;
  titleFitCount: number;
  titleNoFitCount: number;
  droppedPersonalEmail: number;
  droppedDomainMismatch: number;
  finalQualifiedCount: number;
  companiesScored: number;
  totalUniqueCompanies: number;
  titlesScored: number;
  totalTitlesToScore: number;
  createdAt: string;
}

interface LeadRow {
  id: string;
  rowNumber: number;
  email: string | null;
  firstName: string | null;
  cleanedFirstName: string | null;
  lastName: string | null;
  title: string | null;
  companyName: string | null;
  cleanedCompanyName: string | null;
  companyDomain: string | null;
  preprocessingStatus: string;
  companyFit: string;
  titleFit: string;
  postFitStatus: string;
  finalQualified: boolean;
}

type TabKey = "overview" | "prompts" | "files" | "leads";

const PIPELINE_STEPS = [
  { key: "import", label: "Import" },
  { key: "clean", label: "Clean" },
  { key: "company_fit", label: "Company Fit" },
  { key: "title_fit", label: "Title Fit" },
  { key: "finalize", label: "Finalize" },
];

function FitBadge({ value }: { value: string }) {
  if (value === "fit") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        Fit
      </span>
    );
  }
  if (value === "no_fit") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
        No Fit
      </span>
    );
  }
  return <span className="text-slate-400">—</span>;
}

function LeadStatusLabel({ lead }: { lead: LeadRow }) {
  if (lead.finalQualified) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        Qualified
      </span>
    );
  }
  if (lead.preprocessingStatus !== "passed") {
    const map: Record<string, string> = {
      dropped_blank_email: "Blank email",
      dropped_malformed_email: "Malformed email",
      dropped_duplicate_email: "Duplicate email",
      parse_error: "Parse error",
    };
    return (
      <span className="text-xs text-slate-500">
        {map[lead.preprocessingStatus] || lead.preprocessingStatus}
      </span>
    );
  }
  if (lead.postFitStatus === "dropped_personal_email") {
    return <span className="text-xs text-amber-700">Personal email</span>;
  }
  if (lead.postFitStatus === "dropped_domain_mismatch") {
    return <span className="text-xs text-amber-700">Domain mismatch</span>;
  }
  if (lead.companyFit === "no_fit") {
    return <span className="text-xs text-slate-500">Company no fit</span>;
  }
  if (lead.titleFit === "no_fit") {
    return <span className="text-xs text-slate-500">Title no fit</span>;
  }
  return <span className="text-xs text-slate-400">Pending</span>;
}

function CampaignDetailContent() {
  const params = useParams<{ id: string }>();
  const campaignId = params.id;

  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");

  // Prompt editing state
  const [companyPromptDraft, setCompanyPromptDraft] = useState("");
  const [titlePromptDraft, setTitlePromptDraft] = useState("");
  const [savingPrompts, setSavingPrompts] = useState(false);
  const [promptMessage, setPromptMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Leads table state
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [leadsPage, setLeadsPage] = useState(1);
  const [leadsTotalPages, setLeadsTotalPages] = useState(1);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [filterCompanyFit, setFilterCompanyFit] = useState("all");
  const [filterTitleFit, setFilterTitleFit] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const steppingRef = useRef(false);

  const fetchCampaign = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load campaign");
      setCampaign(data.campaign);
      setCompanyPromptDraft(data.campaign.companyFitPrompt || "");
      setTitlePromptDraft(data.campaign.titleFitPrompt || "");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load campaign");
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  useEffect(() => {
    fetchCampaign();
  }, [fetchCampaign]);

  // Drive chunked pipeline processing automatically while campaign is in progress
  useEffect(() => {
    if (!campaign) return;
    const isProcessing =
      campaign.status !== "completed" && campaign.status !== "failed";
    if (!isProcessing || steppingRef.current) return;

    let cancelled = false;
    async function runLoop() {
      steppingRef.current = true;
      try {
        while (!cancelled) {
          const res = await fetch(`/api/campaigns/${campaignId}/step`, {
            method: "POST",
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || "Processing step failed");
          }
          if (cancelled) break;
          setCampaign(data.campaign);
          if (
            data.campaign.status === "completed" ||
            data.campaign.status === "failed"
          ) {
            break;
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Processing failed"
          );
        }
      } finally {
        steppingRef.current = false;
      }
    }

    runLoop();
    return () => {
      cancelled = true;
    };
  }, [campaign?.status, campaignId]);

  const fetchLeads = useCallback(async () => {
    if (!campaign || campaign.status !== "completed") return;
    setLeadsLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(leadsPage),
        pageSize: "50",
        companyFit: filterCompanyFit,
        titleFit: filterTitleFit,
        status: filterStatus,
        search: searchQuery,
      });
      const res = await fetch(
        `/api/campaigns/${campaignId}/leads?${qs.toString()}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok) {
        setLeads(data.leads || []);
        setLeadsTotal(data.total || 0);
        setLeadsTotalPages(data.totalPages || 1);
      }
    } finally {
      setLeadsLoading(false);
    }
  }, [
    campaign,
    campaignId,
    leadsPage,
    filterCompanyFit,
    filterTitleFit,
    filterStatus,
    searchQuery,
  ]);

  useEffect(() => {
    if (activeTab === "leads") {
      fetchLeads();
    }
  }, [activeTab, fetchLeads]);

  async function handleSavePrompts(rerunAfter: boolean) {
    setSavingPrompts(true);
    setPromptMessage(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/prompts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyFitPrompt: companyPromptDraft,
          titleFitPrompt: titlePromptDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save prompts");
      setCampaign(data.campaign);

      if (rerunAfter) {
        const rerunRes = await fetch(`/api/campaigns/${campaignId}/rerun`, {
          method: "POST",
        });
        const rerunData = await rerunRes.json();
        if (!rerunRes.ok) {
          throw new Error(rerunData.error || "Failed to start re-run");
        }
        setCampaign(rerunData.campaign);
      } else {
        setPromptMessage("Prompts saved.");
      }
    } catch (err) {
      setPromptMessage(
        err instanceof Error ? err.message : "Failed to save prompts"
      );
    } finally {
      setSavingPrompts(false);
    }
  }

  function handleCopy(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  if (loading) {
    return (
      <SidebarShell>
        <div className="p-16 flex items-center justify-center text-slate-500 gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading campaign...
        </div>
      </SidebarShell>
    );
  }

  if (!campaign) {
    return (
      <SidebarShell>
        <div className="p-8 bg-white border border-slate-200 rounded-xl text-center">
          <p className="text-sm text-red-600 mb-4">
            {error || "Campaign not found"}
          </p>
          <Link href="/" className="text-sm text-blue-600 hover:underline">
            ← Back to Campaigns
          </Link>
        </div>
      </SidebarShell>
    );
  }

  const isProcessing =
    campaign.status !== "completed" && campaign.status !== "failed";

  // Screen 3: Processing - Progress View
  if (isProcessing) {
    const activeIdx = Math.max(
      2,
      PIPELINE_STEPS.findIndex((s) => s.key === campaign.currentStep)
    );

    return (
      <SidebarShell>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <h1 className="text-2xl font-semibold text-slate-900">
              {campaign.name}
            </h1>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
            Processing
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-8">
          {/* Stepper */}
          <div className="flex items-center justify-between max-w-3xl mx-auto">
            {PIPELINE_STEPS.map((step, idx) => {
              const done = idx < activeIdx;
              const current = idx === activeIdx;
              return (
                <div key={step.key} className="flex items-center flex-1 last:flex-none">
                  <div className="flex flex-col items-center gap-1.5">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${
                        done
                          ? "bg-blue-600 border-blue-600 text-white"
                          : current
                          ? "bg-white border-blue-600 text-blue-600"
                          : "bg-white border-slate-300 text-slate-400"
                      }`}
                    >
                      {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        done || current ? "text-slate-800" : "text-slate-400"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  {idx < PIPELINE_STEPS.length - 1 && (
                    <div
                      className={`flex-1 h-0.5 mx-3 -mt-5 ${
                        done ? "bg-blue-600" : "bg-slate-200"
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="font-medium text-slate-700 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                Processing leads ({campaign.status.replace("_", " ")})...
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {campaign.progressPercent}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300 rounded-full"
                style={{ width: `${campaign.progressPercent}%` }}
              />
            </div>
          </div>

          {/* Live Counters */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500 mb-1">Leads Imported</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.totalImported.toLocaleString()}
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500 mb-1">After Cleaning</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.remainingAfterPreprocessing.toLocaleString()}
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500 mb-1">Companies Scored</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.companiesScored.toLocaleString()}
                <span className="text-xs font-normal text-slate-400 ml-1">
                  / {campaign.totalUniqueCompanies.toLocaleString()}
                </span>
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500 mb-1">Titles Scored</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.titlesScored.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      </SidebarShell>
    );
  }

  return (
    <SidebarShell>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-2xl font-semibold text-slate-900">
            {campaign.name}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {campaign.status === "completed" ? (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
              Completed
            </span>
          ) : (
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
              Failed
            </span>
          )}
          <a
            href={`/api/campaigns/${campaign.id}/export`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </a>
        </div>
      </div>

      {campaign.status === "failed" && campaign.errorMessage && (
        <div className="mb-5 p-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-4">
          <div className="text-sm text-red-700">
            <strong>Pipeline error:</strong> {campaign.errorMessage}
          </div>
          <button
            onClick={() => handleSavePrompts(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-slate-200 mb-6 flex gap-6">
        {(
          [
            { key: "overview", label: "Overview" },
            { key: "prompts", label: "Prompts" },
            { key: "files", label: "Files" },
            { key: "leads", label: "Leads" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW (Screen 6) */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">Total Imported</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.totalImported.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">After Cleaning</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.remainingAfterPreprocessing.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">Company Fit</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.companyFitCount.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">Title Fit</div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.titleFitCount.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">
                Dropped – Personal Email
              </div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.droppedPersonalEmail.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 mb-1">
                Dropped – Domain Mismatch
              </div>
              <div className="text-2xl font-semibold text-slate-900 tabular-nums">
                {campaign.droppedDomainMismatch.toLocaleString()}
              </div>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 shadow-xs">
              <div className="text-xs font-medium text-emerald-700 mb-1">
                Final Qualified Leads
              </div>
              <div className="text-2xl font-bold text-emerald-800 tabular-nums">
                {campaign.finalQualifiedCount.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">
              Processing Breakdown
            </h2>
            <div className="divide-y divide-slate-100 text-sm">
              {[
                {
                  label: "Blank emails (dropped)",
                  value: campaign.droppedBlankEmail,
                },
                {
                  label: "Malformed emails (dropped)",
                  value: campaign.droppedMalformedEmail,
                },
                {
                  label: "Duplicate emails (dropped)",
                  value: campaign.droppedDuplicateEmail,
                },
                ...(campaign.parseErrors > 0
                  ? [
                      {
                        label: "CSV parse errors (dropped)",
                        value: campaign.parseErrors,
                      },
                    ]
                  : []),
                {
                  label: "Company no fit",
                  value: campaign.companyNoFitCount,
                },
                {
                  label: "Title no fit",
                  value: campaign.titleNoFitCount,
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="py-2.5 flex items-center justify-between"
                >
                  <span className="text-slate-600">{row.label}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {row.value.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROMPTS (Screen 4) */}
      {activeTab === "prompts" && (
        <div className="space-y-6">
          {promptMessage && (
            <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-800">
              {promptMessage}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Company-Fit Prompt
              </h2>
              <button
                type="button"
                onClick={() => handleCopy("company", companyPromptDraft)}
                className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800"
              >
                {copiedKey === "company" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={8}
              value={companyPromptDraft}
              onChange={(e) => setCompanyPromptDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-800 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Title-Fit Prompt
              </h2>
              <button
                type="button"
                onClick={() => handleCopy("title", titlePromptDraft)}
                className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800"
              >
                {copiedKey === "title" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={6}
              value={titlePromptDraft}
              onChange={(e) => setTitlePromptDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-800 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={savingPrompts}
              onClick={() => handleSavePrompts(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              <Save className="w-4 h-4" />
              Save Prompts
            </button>
            <button
              type="button"
              disabled={savingPrompts}
              onClick={() => handleSavePrompts(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-xs"
            >
              {savingPrompts ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              Save & Re-run Qualification
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: FILES */}
      {activeTab === "files" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
              <FileSpreadsheet className="w-8 h-8 text-blue-600 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">Leads CSV</div>
                <div className="text-sm font-medium text-slate-900">
                  {campaign.csvFilename || "leads.csv"}
                </div>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
              <FileText className="w-8 h-8 text-blue-600 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">ICP PDF</div>
                <div className="text-sm font-medium text-slate-900">
                  {campaign.icpFilename || "icp.pdf"}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">
              Extracted ICP Text
            </h2>
            <pre className="whitespace-pre-wrap text-xs text-slate-700 font-mono bg-slate-50 p-4 rounded-lg border border-slate-200 max-h-96 overflow-y-auto">
              {campaign.icpText || "No text extracted."}
            </pre>
          </div>
        </div>
      )}

      {/* TAB 4: LEADS (Screen 5) */}
      {activeTab === "leads" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setLeadsPage(1);
                  }}
                  placeholder="Search email, name, company..."
                  className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={filterCompanyFit}
                onChange={(e) => {
                  setFilterCompanyFit(e.target.value);
                  setLeadsPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
              >
                <option value="all">Company Fit: All</option>
                <option value="fit">Company Fit: Fit</option>
                <option value="no_fit">Company Fit: No Fit</option>
              </select>

              <select
                value={filterTitleFit}
                onChange={(e) => {
                  setFilterTitleFit(e.target.value);
                  setLeadsPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
              >
                <option value="all">Title Fit: All</option>
                <option value="fit">Title Fit: Fit</option>
                <option value="no_fit">Title Fit: No Fit</option>
              </select>

              <select
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setLeadsPage(1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
              >
                <option value="all">Status: All</option>
                <option value="qualified">Status: Qualified Only</option>
                <option value="dropped_preprocessing">
                  Status: Dropped (Preprocessing)
                </option>
                <option value="dropped_post_fit">
                  Status: Dropped (Post-Fit)
                </option>
              </select>
            </div>

            <a
              href={`/api/campaigns/${campaign.id}/export`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </a>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-x-auto">
            {leadsLoading ? (
              <div className="p-12 flex items-center justify-center text-slate-500 gap-2 text-sm">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading leads...
              </div>
            ) : leads.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">
                No leads match the selected filters.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">First Name</th>
                    <th className="py-3 px-4">Company</th>
                    <th className="py-3 px-4">Title</th>
                    <th className="py-3 px-4">Company Fit</th>
                    <th className="py-3 px-4">Title Fit</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leads.map((lead) => (
                    <tr key={lead.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-slate-800">
                        {lead.email || "—"}
                      </td>
                      <td className="py-3 px-4 text-slate-800">
                        {lead.cleanedFirstName || lead.firstName || "—"}
                      </td>
                      <td className="py-3 px-4 text-slate-800">
                        {lead.cleanedCompanyName || lead.companyName || "—"}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                        {lead.title || "—"}
                      </td>
                      <td className="py-3 px-4">
                        <FitBadge value={lead.companyFit} />
                      </td>
                      <td className="py-3 px-4">
                        <FitBadge value={lead.titleFit} />
                      </td>
                      <td className="py-3 px-4">
                        <LeadStatusLabel lead={lead} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <div>
              Showing{" "}
              {leadsTotal === 0 ? 0 : (leadsPage - 1) * 50 + 1}–
              {Math.min(leadsPage * 50, leadsTotal)} of{" "}
              {leadsTotal.toLocaleString()}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                disabled={leadsPage <= 1}
                onClick={() => setLeadsPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-medium text-slate-700">
                Page {leadsPage} of {leadsTotalPages}
              </span>
              <button
                disabled={leadsPage >= leadsTotalPages}
                onClick={() =>
                  setLeadsPage((p) => Math.min(leadsTotalPages, p + 1))
                }
                className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </SidebarShell>
  );
}

export default function CampaignDetailPage() {
  return (
    <Suspense
      fallback={
        <SidebarShell>
          <div className="p-16 flex items-center justify-center text-slate-500 gap-2 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading campaign...
          </div>
        </SidebarShell>
      }
    >
      <CampaignDetailContent />
    </Suspense>
  );
}
