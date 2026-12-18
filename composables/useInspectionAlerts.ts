/** Exceptions raised from pre-voting inspections (backend `inspections_router.py`, `/admin/inspections/alerts`). */

import type { InspectionSeverity } from "~/composables/useInspections";

export type AlertStatus = "open" | "acknowledged" | "superseded";

export type InspectionAlert = {
  id: string;
  inspection_id: string;
  code: string;
  polling_unit_name: string;
  lga: string;
  ward: string;
  agent_name: string | null;
  severity: InspectionSeverity;
  /** e.g. bvas_unavailable, quantity_mismatch, late_arrival, condition. */
  kind: string;
  message: string;
  status: AlertStatus;
  created_at: string;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  acknowledge_note: string | null;
  notified_at: string | null;
  notified_push: number | null;
  notified_sms: number | null;
  notified_recipients: number | null;
};

export const ALERT_KIND_LABELS: Record<string, string> = {
  bvas_unavailable: "No working BVAS",
  bvas_fault: "BVAS fault",
  bvas_battery: "BVAS battery low",
  bvas_untested: "BVAS not tested",
  late_arrival: "Late materials",
  quantity_mismatch: "Quantity mismatch",
  serial_mismatch: "Serial mismatch",
  register_shortfall: "Ballot papers below register",
  condition: "Material condition",
};

export function useInspectionAlerts() {
  const { apiBase, authHeaders } = useAdminAuth();

  async function loadAlerts(opts: { status?: AlertStatus | "all"; severity?: InspectionSeverity | "" } = {}): Promise<InspectionAlert[]> {
    const query: Record<string, string> = { status: opts.status || "open" };
    if (opts.severity) query.severity = opts.severity;
    return await $fetch<InspectionAlert[]>(`${apiBase}/admin/inspections/alerts`, { headers: authHeaders(), query });
  }

  async function acknowledgeAlert(id: string, note: string): Promise<InspectionAlert> {
    return await $fetch<InspectionAlert>(`${apiBase}/admin/inspections/alerts/${encodeURIComponent(id)}/acknowledge`, {
      method: "POST",
      headers: authHeaders(),
      body: { note },
    });
  }

  return { loadAlerts, acknowledgeAlert };
}
