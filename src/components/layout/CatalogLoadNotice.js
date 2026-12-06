export default function CatalogLoadNotice({ testId, error, onRetry }) {
  return (
    <div
      role="alert"
      data-testid={testId}
      className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
    >
      <p>Katalog verileri yüklenemedi: {error?.message || "Bilinmeyen hata"}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 inline-flex items-center rounded-md bg-red-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
      >
        Tekrar Dene
      </button>
    </div>
  );
}
