import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import AdminLoginPage from "@/pages/admin/AdminLoginPage";

const AdminAuthContext = createContext({
  logout: async () => {},
});

export function useAdminAuth() {
  return useContext(AdminAuthContext);
}

export default function AdminAuthGate({ children }) {
  const [status, setStatus] = useState(auth ? "loading" : "out");

  useEffect(() => {
    if (!auth) {
      setStatus("out");
      return undefined;
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setStatus(user ? "in" : "out");
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const logout = useCallback(async () => {
    if (auth) {
      await signOut(auth);
    }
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
