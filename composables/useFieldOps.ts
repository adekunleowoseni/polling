/** Election-day field operations: schedule, attendance, turf map, geography (backend election_days.py,
 * attendance_router.py, admin_map_router.py, geo_admin_router.py). */

/** One election held on an election day (backend elections.CONTESTS). */
export type Contest = { code: string; label: string; short: string; district_kind: string | null };

/** The five elections, in ballot order (must match backend/app/elections.py). */
export const CONTESTS: Contest[] = [
  { code: "presidential", label: "Presidential", short: "President", district_kind: null },
  { code: "senate", label: "Senate", short: "Senate", district_kind: "senatorial_district" },
  { code: "house_reps", label: "House of Representatives", short: "Reps", district_kind: "federal_constituency" },
  { code: "governorship", label: "Governorship", short: "Governor", district_kind: null },
  { code: "state_assembly", label: "House of Assembly", short: "Assembly", district_kind: "state_constituency" },
];

export function contestLabel(code: string | null | undefined): string {
  return CONTESTS.find((c) => c.code === code)?.label ?? "";
}

export type ElectionDay = {
  id: string;
  date: string;
  label: string;
  report_by: string;
  polls_open: string;
  polls_close: string;
  contests: Contest[];
  scope: "organization" | "platform";
  editable: boolean;
  /** What agents see: auto (on the day only), show (now), hidden; and days results stay open after. */
  agent_visibility: "auto" | "show" | "hidden";
  results_days: number;
  visibility_overridden: boolean;
};

export type AttendanceRow = {
  agent_id: string;
  agent_name: string;
  phone: string | null;
  code: string;
  polling_unit_name: string;
  state: string;
  lga: string;
  ward: string;
  status: "on_time" | "late" | "absent" | "not_yet";
  checked_in_at: string | null;
  minutes_late: number | null;
  report_by: string;
  is_election_day: boolean;
  distance_m: number | null;
  away: boolean;
};

export type AttendanceSummary = {
  day: string;
  total: number;
  on_time: number;
  late: number;
  absent: number;
  not_yet: number;
  away: number;
  rows: AttendanceRow[];
};

export type MapBubble = { key: string; label: string; lat: number; lng: number; units: number; registered: number; reporting: number; open_alerts: number; present: number };
export type MapPin = {
  code: string;
  name: string;
  lga: string;
  ward: string;
  lat: number;
  lng: number;
  location_source: "catalog" | "admin" | "attendance";
  registered: boolean;
  agent_name: string | null;
  phase_label: string | null;
  bvas_working: boolean | null;
  open_alerts: number;
  attendance: "on_time" | "late" | null;
};
export type MapView = { level: "state" | "lga" | "ward"; lga: string | null; ward: string | null; center_lat: number; center_lng: number; bubbles: MapBubble[]; pins: MapPin[] };
export type MapUnitDetail = {
  code: string;
  name: string;
  lga: string;
  ward: string;
  lat: number;
  lng: number;
  location_source: string;
  location_updated_by: string | null;
  in_scope: boolean;
  can_edit_location: boolean;
  agent_name: string | null;
  agent_phone: string | null;
  phase_label: string | null;
  states: Record<string, unknown>;
  last_event_at: string | null;
  alerts: { severity: string; message: string; desk: string | null; created_at: string }[];
  attendance: { status: string; received_at: string; distance_m: number | null; report_by: string } | null;
};

export type GeoWard = {
  name: string;
  catalog_name: string;
  /** House of Assembly seat the ward votes in. */
  state_constituency: string | null;
  polling_units: number;
  registered_units: number;
  agents: number;
  voters: number;
};
export type GeoLga = {
  name: string;
  catalog_name: string;
  former_names: string[];
  sort_order: number;
  /** Election districts: Senate, House of Reps and House of Assembly results add up by these. */
  senatorial_district: string | null;
  federal_constituency: string | null;
  state_constituency: string | null;
  state_constituency_options: string[];
  unassigned_wards: number;
  polling_units: number;
  registered_units: number;
  agents: number;
  voters: number;
  wards: GeoWard[];
};

export type DistrictKind = "senatorial_district" | "federal_constituency" | "state_constituency";
export type GeoDistrict = { name: string; lgas: string[]; wards: { lga: string; ward: string }[] };
export const DISTRICT_LABELS: Record<DistrictKind, string> = {
  senatorial_district: "Senatorial districts",
  federal_constituency: "Federal constituencies",
  state_constituency: "House of Assembly seats",
};

export type GeoUnit = { code: string; name: string; source: "catalog" | "placeholder" | "added"; renamed: boolean; registered: number; agents: number };
export type WardUnits = { lga: string; ward: string; units: GeoUnit[]; removed: GeoUnit[] };

export const ATTENDANCE_LABELS: Record<string, string> = {
  on_time: "On time",
  late: "Late",
  absent: "Absent",
  not_yet: "Not yet due",
};

export function watTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
}

export function todayWat(): string {
  return new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
}

export function apiError(e: unknown, fallback: string): string {
  const err = e as { statusCode?: number; data?: { detail?: string } };
  if (err?.statusCode === 403) return err.data?.detail || "You don't have permission for this.";
  return err?.data?.detail || fallback;
}

export function useFieldOps() {
  const { apiBase, authHeaders } = useAdminAuth();
  const call = <T>(path: string, opts: Record<string, unknown> = {}) =>
    $fetch<T>(`${apiBase}${path}`, { headers: authHeaders(), ...opts });
  const enc = encodeURIComponent;

  return {
    // Election days
    loadElectionDays: () => call<ElectionDay[]>("/admin/election-days"),
    addElectionDay: (
      body: Omit<ElectionDay, "id" | "editable" | "scope" | "contests" | "agent_visibility" | "results_days" | "visibility_overridden"> & { scope?: string; contests: string[] },
    ) =>
      call<ElectionDay>("/admin/election-days", { method: "POST", body }),
    updateElectionDay: (id: string, body: Partial<Omit<ElectionDay, "contests">> & { contests?: string[] }) => call<ElectionDay>(`/admin/election-days/${enc(id)}`, { method: "PATCH", body }),
    setAgentVisibility: (id: string, body: { agent_visibility: string; results_days: number }) =>
      call<ElectionDay>(`/admin/election-days/${enc(id)}/agents`, { method: "PUT", body }),
    deleteElectionDay: (id: string) => call<void>(`/admin/election-days/${enc(id)}`, { method: "DELETE" }),
    // Attendance
    loadAttendance: (q: { day?: string; status?: string; q?: string }) =>
      call<AttendanceSummary>("/admin/attendance", { query: Object.fromEntries(Object.entries(q).filter(([, v]) => v)) }),
    // Map
    loadMapView: (q: { lga?: string; ward?: string; day?: string }) =>
      call<MapView>("/admin/map/view", { query: Object.fromEntries(Object.entries(q).filter(([, v]) => v)) }),
    loadMapUnit: (code: string) => call<MapUnitDetail>(`/admin/map/units/${enc(code)}`),
    setUnitLocation: (code: string, lat: number, lng: number) => call<MapUnitDetail>(`/admin/map/units/${enc(code)}/location`, { method: "PUT", body: { lat, lng } }),
    resetUnitLocation: (code: string) => call<MapUnitDetail>(`/admin/map/units/${enc(code)}/location`, { method: "DELETE" }),
    // Geography
    loadGeo: () => call<GeoLga[]>("/admin/geo/lgas"),
    loadDistricts: () => call<Record<DistrictKind, GeoDistrict[]>>("/admin/geo/district-list"),
    renameDistrict: (kind: DistrictKind, name: string, new_name: string) =>
      call<Record<DistrictKind, GeoDistrict[]>>("/admin/geo/district-rename", { method: "POST", body: { kind, name, new_name } }),
    setDistricts: (lga: string, body: { senatorial_district?: string; federal_constituency?: string; state_constituencies?: string[] }) =>
      call<GeoLga[]>("/admin/geo/districts", { method: "PATCH", body: { lga, ...body } }),
    setWardSeat: (lga: string, ward: string, state_constituency: string | null) =>
      call<GeoLga[]>("/admin/geo/ward-constituency", { method: "PATCH", body: { lga, ward, state_constituency } }),
    addLga: (name: string) => call<GeoLga[]>("/admin/geo/lgas", { method: "POST", body: { name } }),
    // Names go in the body / query: several contain "/".
    updateLga: (lga: string, body: { name?: string; sort_order?: number }) => call<GeoLga[]>("/admin/geo/lga", { method: "PATCH", body: { lga, ...body } }),
    deleteLga: (lga: string) => call<GeoLga[]>("/admin/geo/lga", { method: "DELETE", query: { lga } }),
    addWard: (lga: string, name: string) => call<GeoLga[]>("/admin/geo/ward", { method: "POST", body: { lga, name } }),
    renameWard: (lga: string, ward: string, name: string) => call<GeoLga[]>("/admin/geo/ward", { method: "PATCH", body: { lga, ward, name } }),
    deleteWard: (lga: string, ward: string) => call<GeoLga[]>("/admin/geo/ward", { method: "DELETE", query: { lga, ward } }),
    wardUnits: (lga: string, ward: string) => call<WardUnits>("/admin/geo/units", { query: { lga, ward } }),
    addUnit: (lga: string, ward: string, code: string, name: string) => call<WardUnits>("/admin/geo/unit", { method: "POST", body: { lga, ward, code, name } }),
    renameUnit: (lga: string, ward: string, code: string, name: string) => call<WardUnits>("/admin/geo/unit", { method: "PATCH", body: { lga, ward, code, name } }),
    removeUnit: (lga: string, ward: string, code: string) => call<WardUnits>("/admin/geo/unit", { method: "DELETE", query: { lga, ward, code } }),
    restoreUnit: (lga: string, ward: string, code: string) => call<WardUnits>("/admin/geo/unit/restore", { method: "POST", body: { lga, ward, code } }),
  };
}
