/** Election-day situation room (backend `unit_status_router.py`, `situation_router.py`). */

export type Severity = "critical" | "warning";

export type UnitStatus = {
  code: string;
  day: string;
  polling_unit_name: string;
  state: string;
  lga: string;
  ward: string;
  agent_name: string | null;
  phase: string | null;
  phase_label: string | null;
  voting_open: boolean;
  suspended: boolean;
  milestones: Record<string, { first_at: string; last_at: string; count: number }>;
  states: Record<string, { value: unknown; at: string }>;
  system: Record<string, { first_at: string }>;
  last_event_at: string | null;
  event_count: number;
  open_alerts: number;
  irev_mapped: boolean;
};

export type UnitEvent = {
  id: string;
  type: string;
  label: string;
  value: unknown;
  note: string;
  actor: "agent" | "system";
  agent_name: string | null;
  received_at: string;
  device_time: string | null;
  retracted: boolean;
};

export type SituationAlert = {
  id: string;
  source: "status" | "inspection";
  rule_id: string;
  rule_name: string;
  desk: string;
  desk_label: string;
  inspection_id: string | null;
  code: string;
  polling_unit_name: string;
  lga: string;
  ward: string;
  day: string | null;
  agent_name: string | null;
  severity: Severity;
  message: string;
  status: "open" | "acknowledged" | "resolved" | "superseded";
  created_at: string;
  resolved_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  acknowledge_note: string | null;
  notified_at: string | null;
  notified_push: number | null;
  notified_sms: number | null;
  notified_recipients: number | null;
};

export type UnitTimeline = { status: UnitStatus; events: UnitEvent[]; alerts: SituationAlert[] };

export type AggregateRow = {
  key: string;
  state: string;
  lga: string | null;
  ward: string | null;
  units: number;
  reporting: number;
  bvas_present_yes: number;
  bvas_present_no: number;
  bvas_working_yes: number;
  bvas_working_no: number;
  bvas_last_report_at: string | null;
  agent_arrived: number;
  voting_started: number;
  suspended: number;
  voting_closed: number;
  result_announced: number;
  irev_seen: number;
  understaffed: number;
  no_security: number;
  outcomes: Record<string, number>;
  left_for_collation: number;
  arrived_collation: number;
  collation_status: string | null;
  collation_status_at: string | null;
  open_alerts: number;
};

export type Rule = {
  id: string;
  name: string;
  description: string;
  source: "status" | "inspection";
  severity: Severity;
  default_desk: string;
  desk: string;
  desk_label: string;
  enabled: boolean;
  timed: boolean;
  sms: boolean;
  default_params: Record<string, number | string>;
  params: Record<string, number | string>;
};

export type SituationConfig = { election_day: string | null; desks: Record<string, string>; my_desk: string | null };

/** Same vocabulary as backend unit_status.py. */
export const OUTCOME_LABELS: Record<string, string> = {
  declared: "Declared",
  inconclusive: "Inconclusive",
  cancelled: "Cancelled",
  suspended: "Suspended",
  not_held: "Did not hold",
};

export const COLLATION_LABELS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  declared: "Declared",
  inconclusive: "Inconclusive",
  suspended: "Suspended",
  cancelled: "Cancelled",
  disrupted: "Disrupted",
};

export const PRESENT_LABELS: Record<string, string> = {
  inec: "INEC officer",
  police: "Police",
  military: "Military / DSS",
  other_party_agents: "Other party agents",
  observers: "Observers",
  media: "Media",
};

export const PARAM_LABELS: Record<string, string> = {
  minutes: "Minutes",
  time: "Time (WAT)",
  min_officials: "Minimum officials",
};

export function eventValueText(type: string, value: unknown): string {
  if (value === null || value === undefined || type === "retract") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (type === "unit_outcome") return OUTCOME_LABELS[String(value)] ?? String(value);
  if (type === "collation_status") return COLLATION_LABELS[String(value)] ?? String(value);
  if (type === "collation_present" && Array.isArray(value)) {
    return value.length ? value.map((v) => PRESENT_LABELS[String(v)] ?? String(v)).join(", ") : "Nobody";
  }
  return String(value);
}

export function stateValue(row: UnitStatus, key: string): unknown {
  return row.states?.[key]?.value;
}

/** The situation room runs on West Africa Time, whatever the viewer's computer is set to. */
export const WAT_ZONE = "Africa/Lagos";

export function timeText(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: WAT_ZONE });
  } catch {
    return iso;
  }
}

export function pct(part: number, whole: number): string {
  return whole ? `${Math.round((part / whole) * 100)}%` : "—";
}

export function useSituation() {
  const { apiBase, authHeaders } = useAdminAuth();
  const get = <T>(path: string, query?: Record<string, string>) => $fetch<T>(`${apiBase}${path}`, { headers: authHeaders(), query });

  return {
    loadUnits: (q: { day?: string; lga?: string; ward?: string } = {}) => get<UnitStatus[]>("/admin/units/status", clean(q)),
    loadTimeline: (code: string, day?: string) => get<UnitTimeline>(`/admin/units/${encodeURIComponent(code)}/timeline`, clean({ day })),
    loadAggregates: (q: { level: "state" | "lga" | "ward"; day?: string; lga?: string }) => get<AggregateRow[]>("/admin/units/aggregates", clean(q)),
    loadAlerts: (q: { status?: string; severity?: string; desk?: string; source?: string; lga?: string; day?: string } = {}) =>
      get<SituationAlert[]>("/admin/situation/alerts", clean({ status: "open", ...q })),
    acknowledgeAlert: (id: string, note: string) =>
      $fetch<SituationAlert>(`${apiBase}/admin/situation/alerts/${encodeURIComponent(id)}/acknowledge`, { method: "POST", headers: authHeaders(), body: { note } }),
    loadRules: () => get<Rule[]>("/admin/situation/rules"),
    updateRule: (id: string, body: { enabled?: boolean; desk?: string; params?: Record<string, number | string> }) =>
      $fetch<Rule>(`${apiBase}/admin/situation/rules/${encodeURIComponent(id)}`, { method: "PATCH", headers: authHeaders(), body }),
    loadConfig: () => get<SituationConfig>("/admin/situation/config"),
    saveConfig: (election_day: string | null) =>
      $fetch<SituationConfig>(`${apiBase}/admin/situation/config`, { method: "PUT", headers: authHeaders(), body: { election_day } }),
  };
}

function clean(q: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as Record<string, string>;
}
