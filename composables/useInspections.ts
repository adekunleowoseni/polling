/** Pre-voting inspections of election materials (backend `inspections_router.py`). */

export type InspectionCondition = "complete" | "shortfall" | "damaged" | "tampered" | "not_received";
export type InspectionSeverity = "critical" | "warning";
export type ArrivalStatus = "on_time" | "late" | "very_late" | "unknown";

export type InspectionIssue = {
  severity: InspectionSeverity;
  /** e.g. condition, quantity_mismatch, serial_mismatch, late_arrival, bvas_unavailable. */
  kind: string;
  message: string;
};

export type InspectionLine = {
  particulars: string;
  quantity: number | null;
  expected_quantity: number | null;
  serial_from: string;
  serial_to: string;
  serial_count: number | null;
  // BVAS devices only.
  bvas_powers_on: boolean | null;
  bvas_correct_unit: boolean | null;
  bvas_authentication_ok: boolean | null;
  bvas_battery_pct: number | null;
};

export type InspectionPhoto = {
  id: string;
  item_key: string;
  sha256: string;
  uploaded_at: string;
};

export type InspectionItem = {
  key: string;
  label: string;
  sensitive: boolean;
  condition: InspectionCondition;
  lines: InspectionLine[];
  notes: string;
  total_quantity: number | null;
  photos: InspectionPhoto[];
};

export type Inspection = {
  id: string;
  polling_unit_id: string;
  code: string;
  polling_unit_name: string;
  state: string;
  ward: string;
  lga: string;
  agent_id: string | null;
  agent_name: string | null;
  items: InspectionItem[];
  materials_arrived_at: string | null;
  arrival_status: ArrivalStatus;
  registered_voters: number | null;
  bvas_working: number | null;
  presiding_officer_name: string;
  notes: string;
  issues: InspectionIssue[];
  inspected_at: string | null;
  submitted_at: string;
  captured_lat: number | null;
  captured_lng: number | null;
  supersedes_id: string | null;
  version: number;
};

export const CONDITION_LABELS: Record<InspectionCondition, string> = {
  complete: "Complete",
  shortfall: "Short supplied",
  damaged: "Damaged",
  tampered: "Tampered with",
  not_received: "Not received",
};

export const ARRIVAL_LABELS: Record<ArrivalStatus, string> = {
  on_time: "On time",
  late: "Late",
  very_late: "Very late",
  unknown: "Not recorded",
};

/** Tailwind classes for a condition pill. */
export function conditionClass(condition: InspectionCondition): string {
  if (condition === "complete") return "bg-action-green/15 text-action-green";
  if (condition === "tampered" || condition === "not_received") return "bg-error/15 text-error";
  return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
}

export function arrivalClass(status: ArrivalStatus): string {
  if (status === "on_time") return "text-action-green";
  if (status === "very_late") return "text-error";
  if (status === "late") return "text-amber-700 dark:text-amber-300";
  return "text-outline";
}

export function severityClass(severity: InspectionSeverity): string {
  return severity === "critical" ? "text-error" : "text-amber-700 dark:text-amber-300";
}

export function criticalCount(row: Inspection): number {
  return row.issues.filter((i) => i.severity === "critical").length;
}

export function submittedMs(row: Inspection): number {
  return Date.parse(row.submitted_at) || 0;
}

/**
 * Newest record per polling unit. A unit can hold records from more than one agent; the newest
 * of them is what the situation room acts on.
 */
export function latestPerUnit(rows: Inspection[]): Inspection[] {
  const seen = new Map<string, Inspection>();
  for (const row of rows) {
    const prev = seen.get(row.code);
    if (!prev || submittedMs(row) > submittedMs(prev)) seen.set(row.code, row);
  }
  return [...seen.values()].sort((a, b) => submittedMs(b) - submittedMs(a));
}

export function inspectionPath(code: string) {
  return `/admin/inspections/${encodeURIComponent(code)}`;
}

export function useInspections() {
  const { apiBase, authHeaders } = useAdminAuth();

  async function loadInspections(opts: { code?: string; withIssues?: boolean } = {}): Promise<Inspection[]> {
    const query: Record<string, string> = {};
    if (opts.code) query.code = opts.code;
    if (opts.withIssues) query.with_issues = "true";
    return await $fetch<Inspection[]>(`${apiBase}/admin/inspections`, { headers: authHeaders(), query });
  }

  /** The photo endpoint needs the admin header, so it can't be an <img src>; fetch it as a blob URL. */
  async function loadPhotoUrl(photoId: string): Promise<string> {
    const blob = await $fetch<Blob>(`${apiBase}/admin/inspections/photos/${encodeURIComponent(photoId)}`, {
      headers: authHeaders(),
      responseType: "blob",
    });
    return URL.createObjectURL(blob);
  }

  return { loadInspections, loadPhotoUrl };
}
