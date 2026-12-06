import { useEffect } from "react";
import { Link } from "react-router";
import { getNavigationTree } from "@/data/catalog-query";
import CatalogLoadNotice from "@/components/layout/CatalogLoadNotice";
import { CatalogState } from "@/hooks/use-cached-catalog";

function MobileDrawerContent({
  isOpen = false,
  onClose,
  navCategories,
  brandName,
  catalog,
  isError,
  error,
  refetch,
}) {
  const categories =
    navCategories || (catalog ? getNavigationTree(catalog) : []);
  const brand = brandName || catalog?.siteSettings?.siteName || "";
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        onClose?.();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        data-testid="mobile-menu-backdrop"
        aria-label="Menüyü kapat"
        tabIndex={-1}
        onClick={() => onClose?.()}
        className="fixed inset-0 border-0 bg-stone-900/50 p-0 backdrop-blur-xs"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mobil menü"
        data-testid="mobile-menu-drawer"
        className="relative z-10 flex h-full w-80 max-w-full flex-col overflow-y-auto overscroll-contain bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-stone-200 pb-4">
          <span className="text-lg font-bold tracking-tight text-stone-900">
            {brand}
          </span>
          <button
            type="button"
            data-testid="mobile-menu-close"
            aria-label="Menüyü kapat"
            onClick={() => onClose?.()}
            className="rounded-md p-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            ✕
          </button>
        </div>

        <nav aria-label="Mobil navigasyon" className="mt-6">
          {isError ? (
            <CatalogLoadNotice
              testId="drawer-catalog-error"
              error={error}
              onRetry={refetch}
            />
          ) : null}
          <ul className="mt-3 space-y-3">
            <li>
              <Link
                to="/"
                onClick={() => onClose?.()}
                className="block rounded-md px-2 py-1.5 text-sm font-medium text-stone-800 hover:bg-stone-100"
              >
                Anasayfa
              </Link>
            </li>
            {categories.map((category) => (
              <li key={category.slug} className="pt-1">
                <Link
                  to={category.href}
                  onClick={() => onClose?.()}
                  className="block rounded-md px-2 py-1.5 text-sm font-semibold text-stone-900 hover:bg-stone-100"
                >
                  {category.name}
                </Link>
                {category.children.length > 0 && (
                  <ul className="mt-1 ml-3 space-y-1 border-l border-stone-200 pl-3">
                    {category.children.map((child) => (
                      <li key={child.slug}>
                        <Link
                          to={child.href}
                          onClick={() => onClose?.()}
                          className="block rounded-md px-2 py-1 text-xs text-stone-600 hover:bg-stone-50 hover:text-stone-900"
                        >
                          {child.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}

export default function MobileDrawer(props) {
  return (
    <CatalogState>
      {(state) => (
        <MobileDrawerContent
          {...props}
          catalog={state.catalog}
          isError={state.isError}
          error={state.error}
          refetch={state.refetch}
        />
      )}
    </CatalogState>
  );
}
