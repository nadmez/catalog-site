import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminFetch, invalidateStorefrontCatalog } from "@/admin/api";
import { ADMIN_CATALOG_PATH } from "@/api/endpoints.js";

export function useAdminCatalog() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-catalog"],
    queryFn: () => adminFetch(ADMIN_CATALOG_PATH),
  });

  return {
    ...query,
    invalidate: () => invalidateStorefrontCatalog(queryClient),
  };
}
