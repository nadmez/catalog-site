import { QueryClientContext } from "@tanstack/react-query";
import { useContext } from "react";
import { useCatalog } from "@/hooks/use-products";

const emptyCatalogState = {
  catalog: null,
  isError: false,
  error: null,
  refetch() {},
};

function CatalogQuery({ children }) {
  const query = useCatalog();
  return children({
    catalog: query.data ?? null,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  });
}

export function CatalogState({ children }) {
  const client = useContext(QueryClientContext);
  if (!client) return children(emptyCatalogState);
  return <CatalogQuery>{children}</CatalogQuery>;
}
