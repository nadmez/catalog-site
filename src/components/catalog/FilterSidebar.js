import { termsMatch } from "@/data/catalog-query";

export default function FilterSidebar({
  facets,
  inStockOnly = false,
  attributes = {},
  onToggleInStock,
  onToggleAttributeTerm,
}) {
  const inStockCount = facets?.inStockCount ?? 0;
  const isInStockDisabled = inStockCount === 0 && !inStockOnly;
  const availableAttributes = Array.isArray(facets?.availableAttributes)
    ? facets.availableAttributes
    : [];

  return (
    <div className="space-y-6 rounded-lg border border-stone-200 bg-white p-4">
      <div>
        <label
          className={`flex items-center justify-between gap-2 text-sm ${
            isInStockDisabled
              ? "cursor-not-allowed text-stone-400"
              : "cursor-pointer text-stone-800"
          }`}
        >
          <span className="flex items-center gap-2">
            <input
              type="checkbox"
              data-testid="filter-in-stock-checkbox"
              checked={Boolean(inStockOnly)}
              disabled={isInStockDisabled}
              onChange={() => onToggleInStock?.(!inStockOnly)}
              className="h-4 w-4 rounded border-stone-300 text-stone-900 focus:ring-stone-500"
            />
            <span>Sadece stoktakiler</span>
          </span>
          <span className="text-xs text-stone-500">({inStockCount})</span>
        </label>
      </div>

      {availableAttributes.map((attr) => {
        if (!attr?.slug) return null;
        const terms = Array.isArray(attr.terms) ? attr.terms : [];
        const selectedTerms = Array.isArray(attributes?.[attr.slug])
          ? attributes[attr.slug]
          : [];

        return (
          <div
            key={attr.slug}
            data-testid={`filter-attribute-group-${attr.slug}`}
            className="border-t border-stone-200 pt-4"
          >
            <h3 className="mb-2 text-xs font-semibold tracking-wider text-stone-500 uppercase">
              {attr.name}
            </h3>
            <div className="space-y-1.5">
              {terms.map((term) => {
                if (!term?.slug) return null;
                const count = facets?.attributes?.[attr.slug]?.[term.slug] ?? 0;
                const isSelected = selectedTerms.some((sel) =>
                  termsMatch(sel, term.slug)
                );
                const isDisabled = count === 0 && !isSelected;
                const hasSwatch =
                  typeof term.swatch === "string" && term.swatch.length > 0;

                if (hasSwatch) {
                  return (
                    <button
                      key={term.slug}
                      type="button"
                      data-testid={`filter-swatch-${attr.slug}-${term.slug}`}
                      aria-pressed={isSelected}
                      disabled={isDisabled}
                      onClick={() =>
                        onToggleAttributeTerm?.(attr.slug, term.slug)
                      }
                      className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm transition ${
                        isSelected
                          ? "bg-stone-900 font-medium text-white"
                          : isDisabled
                            ? "cursor-not-allowed opacity-45"
                            : "text-stone-700 hover:bg-stone-100"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          data-testid={`swatch-color-${term.slug}`}
                          style={{ backgroundColor: term.swatch }}
                          className="inline-block h-4 w-4 shrink-0 rounded-full border border-stone-300"
                        />
                        <span>{term.name}</span>
                      </span>
                      <span
                        className={`text-xs ${
                          isSelected ? "text-stone-200" : "text-stone-500"
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                }

                return (
                  <label
                    key={term.slug}
                    className={`flex items-center justify-between gap-2 rounded px-1 py-0.5 text-sm ${
                      isDisabled
                        ? "cursor-not-allowed text-stone-400"
                        : "cursor-pointer text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        data-testid={`filter-checkbox-${attr.slug}-${term.slug}`}
                        checked={isSelected}
                        disabled={isDisabled}
                        onChange={() =>
                          onToggleAttributeTerm?.(attr.slug, term.slug)
                        }
                        className="h-4 w-4 rounded border-stone-300 text-stone-900 focus:ring-stone-500"
                      />
                      <span>{term.name}</span>
                    </span>
                    <span className="text-xs text-stone-500">({count})</span>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
