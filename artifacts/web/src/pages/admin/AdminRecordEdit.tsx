import React, { useEffect, useState } from "react";
import { useParams, Link } from "wouter";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Loader2, Save, Trash2, ExternalLink, Flag } from "lucide-react";
import { formatRecordTypeLabel } from "@/lib/format";
import { getRecordRoute, getAdminRecordEditRoute } from "@/lib/routes";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type AdminRecord = {
  id: number;
  title: string;
  summary: string | null;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  reviewNote: string | null;
  disclosureNote: string | null;
  directness: string;
  confidenceBand: string;
  ecRef: string | null;
  adminFlagged: boolean;
  personId: number | null;
  organisationId: number | null;
  appgId: number | null;
  councilId: number | null;
  planningApplicationId: number | null;
  committeeId: number | null;
  rawSourceRowId: number | null;
  updatedAt: string;
  source: { id: number; name: string; sourceType: string };
  donationDetail: {
    donorName: string;
    donorType: string | null;
    amount: string;
    receivedDate: string | null;
    acceptedDate: string | null;
  } | null;
  interestDetail: {
    interestType: string;
    description: string | null;
    registeredDate: string | null;
  } | null;
  travelDetail: {
    destination: string;
    purpose: string | null;
    cost: string | null;
    sponsor: string | null;
    travelDates: string | null;
  } | null;
  appgOfficerDetail: { role: string; appointedDate: string | null } | null;
  appgSupportDetail: { supportType: string; value: string | null; provider: string | null } | null;
};

const REVIEW_STATUSES = ["unreviewed", "auto_ingested", "human_checked", "disputed", "corrected"] as const;

const RECORD_TYPES = [
  "donation",
  "interest",
  "travel",
  "appg_officer",
  "appg_support",
  "local_register_entry",
  "planning_application",
  "committee_membership",
  "ch_officer_snapshot",
] as const;

/** No per-type detail table in admin UI; use core fields and entity link IDs. */
const RECORD_TYPES_WITHOUT_TYPED_DETAIL = new Set<string>([
  "local_register_entry",
  "planning_application",
  "committee_membership",
  "ch_officer_snapshot",
]);

const DIRECTNESS_OPTIONS = ["direct", "inferred"] as const;
const CONFIDENCE_OPTIONS = ["low", "medium", "high"] as const;

export default function AdminRecordEdit() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<AdminRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const [form, setForm] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!Number.isFinite(id) || id <= 0) {
      setLoading(false);
      setError("Invalid record id");
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await adminFetch(`${baseUrl}/api/admin/records/${id}`);
        if (!res.ok) {
          throw new Error(await res.text().catch(() => res.statusText));
        }
        const data = (await res.json()) as AdminRecord;
        if (cancelled) return;
        setRecord(data);
        setForm({
          title: data.title,
          summary: data.summary ?? "",
          recordType: data.recordType,
          date: data.date ? data.date.slice(0, 10) : "",
          amount: data.amount ?? "",
          reviewStatus: data.reviewStatus,
          reviewNote: data.reviewNote ?? "",
          disclosureNote: data.disclosureNote ?? "",
          directness: data.directness,
          confidenceBand: data.confidenceBand,
          ecRef: data.ecRef ?? "",
          adminFlagged: data.adminFlagged,
          personId: data.personId ?? "",
          organisationId: data.organisationId ?? "",
          appgId: data.appgId ?? "",
          donationDonorName: data.donationDetail?.donorName ?? "",
          donationDonorType: data.donationDetail?.donorType ?? "",
          donationAmount: data.donationDetail?.amount ?? "",
          donationReceived: data.donationDetail?.receivedDate ? data.donationDetail.receivedDate.slice(0, 10) : "",
          donationAccepted: data.donationDetail?.acceptedDate ? data.donationDetail.acceptedDate.slice(0, 10) : "",
          interestType: data.interestDetail?.interestType ?? "",
          interestDescription: data.interestDetail?.description ?? "",
          interestRegistered: data.interestDetail?.registeredDate ? data.interestDetail.registeredDate.slice(0, 10) : "",
          travelDestination: data.travelDetail?.destination ?? "",
          travelPurpose: data.travelDetail?.purpose ?? "",
          travelCost: data.travelDetail?.cost ?? "",
          travelSponsor: data.travelDetail?.sponsor ?? "",
          travelDates: data.travelDetail?.travelDates ?? "",
          appgRole: data.appgOfficerDetail?.role ?? "",
          appgAppointed: data.appgOfficerDetail?.appointedDate ? data.appgOfficerDetail.appointedDate.slice(0, 10) : "",
          appgSupportType: data.appgSupportDetail?.supportType ?? "",
          appgSupportValue: data.appgSupportDetail?.value ?? "",
          appgSupportProvider: data.appgSupportDetail?.provider ?? "",
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load record");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const numOrNull = (v: unknown): number | null => {
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  async function handleSave() {
    if (!record) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const body: Record<string, unknown> = {
        title: String(form.title ?? ""),
        summary: form.summary === "" ? null : String(form.summary),
        recordType: String(form.recordType ?? record.recordType),
        date: form.date === "" ? null : String(form.date),
        amount: form.amount === "" ? null : String(form.amount),
        reviewStatus: String(form.reviewStatus ?? record.reviewStatus),
        reviewNote: form.reviewNote === "" ? null : String(form.reviewNote),
        disclosureNote: form.disclosureNote === "" ? null : String(form.disclosureNote),
        directness: String(form.directness ?? record.directness),
        confidenceBand: String(form.confidenceBand ?? record.confidenceBand),
        ecRef: form.ecRef === "" ? null : String(form.ecRef),
        adminFlagged: Boolean(form.adminFlagged),
        personId: numOrNull(form.personId),
        organisationId: numOrNull(form.organisationId),
        appgId: numOrNull(form.appgId),
        councilId: numOrNull(form.councilId),
        planningApplicationId: numOrNull(form.planningApplicationId),
        committeeId: numOrNull(form.committeeId),
      };

      const detailType = String(form.recordType ?? record.recordType);
      if (detailType === "donation") {
        body.donationDetail = {
          donorName: String(form.donationDonorName ?? ""),
          donorType: form.donationDonorType === "" ? null : String(form.donationDonorType),
          amount: String(form.donationAmount ?? ""),
          receivedDate: form.donationReceived === "" ? null : String(form.donationReceived),
          acceptedDate: form.donationAccepted === "" ? null : String(form.donationAccepted),
        };
      }
      if (detailType === "interest") {
        body.interestDetail = {
          interestType: String(form.interestType ?? ""),
          description: form.interestDescription === "" ? null : String(form.interestDescription),
          registeredDate: form.interestRegistered === "" ? null : String(form.interestRegistered),
        };
      }
      if (detailType === "travel") {
        body.travelDetail = {
          destination: String(form.travelDestination ?? ""),
          purpose: form.travelPurpose === "" ? null : String(form.travelPurpose),
          cost: form.travelCost === "" ? null : String(form.travelCost),
          sponsor: form.travelSponsor === "" ? null : String(form.travelSponsor),
          travelDates: form.travelDates === "" ? null : String(form.travelDates),
        };
      }
      if (detailType === "appg_officer") {
        body.appgOfficerDetail = {
          role: String(form.appgRole ?? ""),
          appointedDate: form.appgAppointed === "" ? null : String(form.appgAppointed),
        };
      }
      if (detailType === "appg_support") {
        body.appgSupportDetail = {
          supportType: String(form.appgSupportType ?? ""),
          value: form.appgSupportValue === "" ? null : String(form.appgSupportValue),
          provider: form.appgSupportProvider === "" ? null : String(form.appgSupportProvider),
        };
      }

      const res = await adminFetch(`${baseUrl}/api/admin/records/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || res.statusText);
      }
      const json = (await res.json()) as { record: AdminRecord };
      setRecord(json.record);
      setForm((f) => ({
        ...f,
        councilId: json.record.councilId ?? "",
        planningApplicationId: json.record.planningApplicationId ?? "",
        committeeId: json.record.committeeId ?? "",
      }));
      setSaveMsg("Saved.");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const isApproved = record?.reviewStatus === "human_checked" || record?.reviewStatus === "corrected";

  async function handleDelete() {
    if (isApproved) return;
    if (!record || !window.confirm(`Permanently delete record #${record.id}? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      const res = await adminFetch(`${baseUrl}/api/admin/records/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await res.text());
      window.location.href = "/admin/review";
    } catch (e) {
      alert(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <AdminLayout>
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-3" />
          Loading record…
        </div>
      </AdminLayout>
    );
  }

  if (error || !record) {
    return (
      <AdminLayout>
        <EmptyState title="Record not found" description={error ?? "Invalid id"} />
        <Link href="/admin/review" className="text-primary text-sm mt-4 inline-block">
          Back to review queue
        </Link>
      </AdminLayout>
    );
  }

  const inputCls =
    "w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

  const effectiveType = String(form.recordType ?? record.recordType);

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
            Edit record #{record.id}
            {record.adminFlagged && (
              <Badge variant="outline" className="text-amber-800 border-amber-300 bg-amber-50">
                <Flag className="w-3 h-3 mr-1" /> Flagged
              </Badge>
            )}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Source: {record.source.name}{" "}
            <span className="text-xs">({record.source.sourceType})</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={getRecordRoute(record.id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm px-3 py-2 rounded-md border border-border hover:bg-slate-100"
          >
            <ExternalLink className="w-4 h-4" /> Public view
          </a>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1 text-sm px-3 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving…" : "Save"}
          </button>
          {!isApproved ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-1 text-sm px-3 py-2 rounded-md border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? "…" : "Delete"}
            </button>
          ) : (
            <span className="text-xs text-muted-foreground max-w-[14rem] text-right">
              Approved records cannot be deleted (audit trail).
            </span>
          )}
        </div>
      </div>

      {saveMsg && (
        <div className={`mb-4 text-sm ${saveMsg === "Saved." ? "text-emerald-700" : "text-red-600"}`}>{saveMsg}</div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h3 className="font-medium text-foreground">Core</h3>
          <label className="block text-xs text-muted-foreground">Title</label>
          <input
            className={inputCls}
            value={String(form.title ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
          <label className="block text-xs text-muted-foreground">Summary</label>
          <textarea
            className={`${inputCls} min-h-[80px]`}
            value={String(form.summary ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-muted-foreground">Record type</label>
              <select
                className={inputCls}
                value={effectiveType}
                onChange={(e) => setForm((f) => ({ ...f, recordType: e.target.value }))}
              >
                {!RECORD_TYPES.includes(effectiveType as (typeof RECORD_TYPES)[number]) && (
                  <option value={effectiveType}>{formatRecordTypeLabel(effectiveType)}</option>
                )}
                {RECORD_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {formatRecordTypeLabel(rt)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">Date</label>
              <input type="date" className={inputCls} value={String(form.date ?? "")} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
            </div>
          </div>
          <label className="block text-xs text-muted-foreground">Amount (canonical)</label>
          <input className={inputCls} value={String(form.amount ?? "")} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="font-medium text-foreground">Review & provenance</h3>
          <label className="block text-xs text-muted-foreground">Review status</label>
          <select
            className={inputCls}
            value={String(form.reviewStatus ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, reviewStatus: e.target.value }))}
          >
            {REVIEW_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="block text-xs text-muted-foreground">Review note</label>
          <textarea
            className={`${inputCls} min-h-[60px]`}
            value={String(form.reviewNote ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, reviewNote: e.target.value }))}
          />
          <label className="block text-xs text-muted-foreground">Disclosure note (data gaps)</label>
          <textarea
            className={`${inputCls} min-h-[50px]`}
            placeholder="When amount is withheld or not applicable"
            value={String(form.disclosureNote ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, disclosureNote: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-muted-foreground">Directness</label>
              <select
                className={inputCls}
                value={String(form.directness ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, directness: e.target.value }))}
              >
                {DIRECTNESS_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">Confidence</label>
              <select
                className={inputCls}
                value={String(form.confidenceBand ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, confidenceBand: e.target.value }))}
              >
                {CONFIDENCE_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="block text-xs text-muted-foreground">EC / register reference</label>
          <input
            className={`${inputCls} font-mono text-sm`}
            placeholder="Distinct id from source register"
            value={String(form.ecRef ?? "")}
            onChange={(e) => setForm((f) => ({ ...f, ecRef: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.adminFlagged)}
              onChange={(e) => setForm((f) => ({ ...f, adminFlagged: e.target.checked }))}
            />
            Flag for admin follow-up
          </label>
          <p className="text-xs text-muted-foreground">Raw row id: {record.rawSourceRowId ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Updated: {record.updatedAt}</p>
        </Card>

        <Card className="p-4 space-y-3 md:col-span-2">
          <h3 className="font-medium text-foreground">Entity links (IDs)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-muted-foreground">person_id</label>
              <input className={inputCls} value={String(form.personId ?? "")} onChange={(e) => setForm((f) => ({ ...f, personId: e.target.value }))} />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">organisation_id</label>
              <input
                className={inputCls}
                value={String(form.organisationId ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">appg_id</label>
              <input className={inputCls} value={String(form.appgId ?? "")} onChange={(e) => setForm((f) => ({ ...f, appgId: e.target.value }))} />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">council_id</label>
              <input className={inputCls} value={String(form.councilId ?? "")} onChange={(e) => setForm((f) => ({ ...f, councilId: e.target.value }))} />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">planning_application_id</label>
              <input
                className={inputCls}
                value={String(form.planningApplicationId ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, planningApplicationId: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground">committee_id</label>
              <input className={inputCls} value={String(form.committeeId ?? "")} onChange={(e) => setForm((f) => ({ ...f, committeeId: e.target.value }))} />
            </div>
          </div>
        </Card>

        {RECORD_TYPES_WITHOUT_TYPED_DETAIL.has(effectiveType) && (
          <Card className="p-4 space-y-2 md:col-span-2 border-dashed border-amber-200 bg-amber-50/50">
            <h3 className="font-medium text-foreground">Record type: {formatRecordTypeLabel(effectiveType)}</h3>
            <p className="text-sm text-muted-foreground">
              There is no separate typed detail table for this record type in this editor. Use the core fields and entity link IDs above (including council / planning / committee when relevant).
            </p>
          </Card>
        )}

        {effectiveType === "donation" && (
          <Card className="p-4 space-y-3 md:col-span-2">
            <h3 className="font-medium text-foreground">Donation details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground">Donor name</label>
                <input
                  className={inputCls}
                  value={String(form.donationDonorName ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, donationDonorName: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground">Donor type</label>
                <input
                  className={inputCls}
                  value={String(form.donationDonorType ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, donationDonorType: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground">Detail amount</label>
                <input
                  className={inputCls}
                  value={String(form.donationAmount ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, donationAmount: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-muted-foreground">Received</label>
                  <input
                    type="date"
                    className={inputCls}
                    value={String(form.donationReceived ?? "")}
                    onChange={(e) => setForm((f) => ({ ...f, donationReceived: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-foreground">Accepted</label>
                  <input
                    type="date"
                    className={inputCls}
                    value={String(form.donationAccepted ?? "")}
                    onChange={(e) => setForm((f) => ({ ...f, donationAccepted: e.target.value }))}
                  />
                </div>
              </div>
            </div>
          </Card>
        )}

        {effectiveType === "interest" && (
          <Card className="p-4 space-y-3 md:col-span-2">
            <h3 className="font-medium text-foreground">Interest details</h3>
            <input
              className={inputCls}
              placeholder="Interest type"
              value={String(form.interestType ?? "")}
              onChange={(e) => setForm((f) => ({ ...f, interestType: e.target.value }))}
            />
            <input type="date" className={inputCls} value={String(form.interestRegistered ?? "")} onChange={(e) => setForm((f) => ({ ...f, interestRegistered: e.target.value }))} />
            <textarea
              className={`${inputCls} min-h-[100px]`}
              placeholder="Description"
              value={String(form.interestDescription ?? "")}
              onChange={(e) => setForm((f) => ({ ...f, interestDescription: e.target.value }))}
            />
          </Card>
        )}

        {effectiveType === "travel" && (
          <Card className="p-4 space-y-3 md:col-span-2">
            <h3 className="font-medium text-foreground">Travel details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                className={inputCls}
                placeholder="Destination"
                value={String(form.travelDestination ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, travelDestination: e.target.value }))}
              />
              <input
                className={inputCls}
                placeholder="Purpose"
                value={String(form.travelPurpose ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, travelPurpose: e.target.value }))}
              />
              <input
                className={inputCls}
                placeholder="Cost"
                value={String(form.travelCost ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, travelCost: e.target.value }))}
              />
              <input
                className={inputCls}
                placeholder="Sponsor"
                value={String(form.travelSponsor ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, travelSponsor: e.target.value }))}
              />
              <input
                className={inputCls}
                placeholder="Travel dates (text)"
                value={String(form.travelDates ?? "")}
                onChange={(e) => setForm((f) => ({ ...f, travelDates: e.target.value }))}
              />
            </div>
          </Card>
        )}

        {effectiveType === "appg_officer" && (
          <Card className="p-4 space-y-3 md:col-span-2">
            <h3 className="font-medium text-foreground">APPG officer details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground">Role</label>
                <input
                  className={inputCls}
                  value={String(form.appgRole ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, appgRole: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground">Appointed</label>
                <input
                  type="date"
                  className={inputCls}
                  value={String(form.appgAppointed ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, appgAppointed: e.target.value }))}
                />
              </div>
            </div>
          </Card>
        )}

        {effectiveType === "appg_support" && (
          <Card className="p-4 space-y-3 md:col-span-2">
            <h3 className="font-medium text-foreground">APPG support details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground">Support type</label>
                <input
                  className={inputCls}
                  value={String(form.appgSupportType ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, appgSupportType: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground">Value</label>
                <input
                  className={inputCls}
                  value={String(form.appgSupportValue ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, appgSupportValue: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-muted-foreground">Provider</label>
                <input
                  className={inputCls}
                  value={String(form.appgSupportProvider ?? "")}
                  onChange={(e) => setForm((f) => ({ ...f, appgSupportProvider: e.target.value }))}
                />
              </div>
            </div>
          </Card>
        )}
      </div>

      <p className="mt-8 text-xs text-muted-foreground">
        Open another: <span className="font-mono">/admin/record/&lt;id&gt;</span> — e.g.{" "}
        <Link href={getAdminRecordEditRoute(record.id + 1)} className="text-primary hover:underline">
          next id
        </Link>
      </p>
    </AdminLayout>
  );
}
