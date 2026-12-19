export type PackageDistribution = {
  id: string;
  title: string;
  state: string;
  target_scope?: "all" | "lga" | "ward" | "polling_unit";
  lga: string;
  ward: string;
  polling_unit_code: string | null;
  polling_unit_name: string | null;
  states?: string[];
  lgas?: string[];
  wards?: string[];
  polling_unit_codes?: string[];
  audience: string;
  package_count: number;
  packages_claimed: number;
  eligible_count: number;
  status: string;
  agent_id: string | null;
  agent_name: string | null;
  created_at: string;
  accepted_at: string | null;
  logistics_priority?: "express" | "hub" | "print";
  count_mode?: "auto" | "manual";
};

export type PackageDistributionCreate = {
  title: string;
  state: string;
  target_scope?: "all" | "lga" | "ward" | "polling_unit";
  lga?: string;
  ward?: string;
  polling_unit_code?: string;
  polling_unit_name?: string;
  states?: string[];
  lgas?: string[];
  wards?: string[];
  polling_unit_codes?: string[];
  audience?: "voter" | "member" | "both";
  package_count?: number;
  auto_count?: boolean;
  logistics_priority?: "express" | "hub" | "print";
};

export type PackageKit = {
  id: string;
  title: string;
  detail: string;
  form_title: string;
  stock_label: string;
  default_audience: string;
  slug?: string | null;
  is_default?: boolean;
  created_at: string;
};

export type PackageKitCreate = {
  title: string;
  detail?: string;
  form_title?: string;
  stock_label?: string;
  default_audience?: "voter" | "member" | "both";
};

export function usePackages() {
  const config = useRuntimeConfig();
  const { authHeaders } = useAdminAuth();

  async function loadDistributions(): Promise<PackageDistribution[]> {
    return await $fetch<PackageDistribution[]>(`${config.public.apiBase}/admin/packages`, {
      headers: authHeaders(),
    });
  }

  async function createDistribution(body: PackageDistributionCreate): Promise<PackageDistribution> {
    return await $fetch<PackageDistribution>(`${config.public.apiBase}/admin/packages`, {
      method: "POST",
      headers: authHeaders(),
      body,
    });
  }

  async function loadKits(): Promise<PackageKit[]> {
    return await $fetch<PackageKit[]>(`${config.public.apiBase}/admin/packages/kits`, {
      headers: authHeaders(),
    });
  }

  async function createKit(body: PackageKitCreate): Promise<PackageKit> {
    return await $fetch<PackageKit>(`${config.public.apiBase}/admin/packages/kits`, {
      method: "POST",
      headers: authHeaders(),
      body,
    });
  }

  async function deleteKit(kitId: string): Promise<void> {
    await $fetch(`${config.public.apiBase}/admin/packages/kits/${kitId}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
  }

  async function updateDistribution(
    id: string,
    body: { logistics_priority?: "express" | "hub" | "print"; auto_count?: boolean; package_count?: number },
  ): Promise<PackageDistribution> {
    return await $fetch<PackageDistribution>(`${config.public.apiBase}/admin/packages/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: authHeaders(),
      body,
    });
  }

  return { loadDistributions, createDistribution, updateDistribution, loadKits, createKit, deleteKit };
}
