import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { adminFetch } from "@/admin/api";
import { ADMIN_LOGOUT_PATH, ADMIN_SESSION_PATH } from "@/api/endpoints.js";
import AdminLoginPage from "@/pages/admin/AdminLoginPage";

const AdminAuthContext = createContext({
  logout: async () => {},
});

export function useAdminAuth() {
  return useContext(AdminAuthContext);
}

export default function AdminAuthGate({ children }) {
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    let active = true;
    adminFetch(ADMIN_SESSION_PATH)
      .then((data) => {
        if (active) setStatus(data?.authenticated ? "in" : "out");
      })
      .catch(() => {
        if (active) setStatus("out");
      });
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    await adminFetch(ADMIN_LOGOUT_PATH, { method: "POST", body: {} });
    setStatus("out");
  }, []);
  const authValue = useMemo(() => ({ logout }), [logout]);

  if (status === "loading") {
    return (
      <p
        data-testid="admin-auth-loading"
        className="p-8 text-sm text-stone-600"
      >
        Yükleniyor…
      </p>
    );
  }

  if (status === "out") {
    return <AdminLoginPage onSuccess={() => setStatus("in")} />;
  }

  return (
    <AdminAuthContext.Provider value={authValue}>
      {children}
    </AdminAuthContext.Provider>
  );
}
