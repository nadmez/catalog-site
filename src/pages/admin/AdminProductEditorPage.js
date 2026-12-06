import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import AdminProductForm from "@/components/admin/AdminProductForm";
import { useAdminCatalog } from "@/admin/use-admin-catalog";

export default function AdminProductEditorPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [showSavedToast, setShowSavedToast] = useState(
    () => location.state?.productSaved === true
  );
  const isNew = !id || id === "yeni";

  useEffect(() => {
    if (location.state?.productSaved === true) setShowSavedToast(true);
  }, [location.state]);
  const {
    data: catalog,
    isPending,
    isError,
    error,
    invalidate,
  } = useAdminCatalog();

  const product = isNew
    ? null
    : (catalog?.products || []).find((item) => item.id === Number(id)) || null;

  let page = null;
  if (isPending) {
    page = <p>Yükleniyor…</p>;
  } else if (isError) {
    page = <p role="alert">{error.message}</p>;
  } else if (!isNew && !product) {
    page = (
      <div className="space-y-4">
        <p>Ürün bulunamadı.</p>
        <Link to="/admin/urunler" className="text-sm underline">
          Listeye dön
        </Link>
      </div>
    );
  } else {
    page = (
      <div className="max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">
            {isNew ? "Yeni ürün" : "Ürünü düzenle"}
          </h1>
          <div className="flex items-center gap-4">
            {product?.slug ? (
              <Link to={`/urun/${product.slug}`} className="text-sm underline">
                Ürüne Git
              </Link>
            ) : null}
            <Link to="/admin/urunler" className="text-sm underline">
              Listeye dön
            </Link>
          </div>
        </div>
        <AdminProductForm
          key={isNew ? "yeni" : id}
          productId={isNew ? null : Number(id)}
          catalog={catalog}
          invalidate={invalidate}
          onSaved={() => setShowSavedToast(true)}
          onCreated={(createdId) =>
            navigate(`/admin/urunler/${createdId}`, {
              state: { productSaved: true },
            })
          }
        />
      </div>
    );
  }

  return (
    <>
      {page}
      {showSavedToast ? (
        <div
          role="status"
          data-testid="admin-product-toast"
          className="fixed right-4 bottom-4 z-50 rounded-md bg-stone-900 px-4 py-3 text-sm font-medium text-white shadow-lg"
        >
          Ürün Başarıyla Kaydedildi
        </div>
      ) : null}
    </>
  );
}
