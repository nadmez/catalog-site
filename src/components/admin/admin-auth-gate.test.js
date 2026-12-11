import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const {
  onAuthStateChangedMock,
  signOutMock,
  signInWithEmailAndPasswordMock,
  mockAuth,
} = vi.hoisted(() => ({
  onAuthStateChangedMock: vi.fn(),
  signOutMock: vi.fn(),
  signInWithEmailAndPasswordMock: vi.fn(),
  mockAuth: { currentUser: null },
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (...args) => onAuthStateChangedMock(...args),
  signOut: (...args) => signOutMock(...args),
  signInWithEmailAndPassword: (...args) =>
    signInWithEmailAndPasswordMock(...args),
}));

vi.mock("@/lib/firebase", () => ({
  auth: mockAuth,
  RTDB_URL: "https://demo-default-rtdb.europe-west1.firebasedatabase.app",
  getRtdbUrl: () =>
    "https://demo-default-rtdb.europe-west1.firebasedatabase.app",
}));

import AdminAuthGate, { useAdminAuth } from "@/components/admin/AdminAuthGate";
import AdminLoginPage from "@/pages/admin/AdminLoginPage";

function ProtectedChild() {
  const { logout } = useAdminAuth();
  return (
    <div>
      <p data-testid="protected-content">Gizli Panel</p>
      <button type="button" onClick={logout}>
        Çıkış
      </button>
    </div>
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  onAuthStateChangedMock.mockReset();
  signOutMock.mockReset();
  signInWithEmailAndPasswordMock.mockReset();
});

describe("AdminAuthGate (Firebase Auth)", () => {
  it("shows loading until onAuthStateChanged fires, then renders children when signed in and signs out via firebase signOut", async () => {
    let authCallback = null;
    const unsubscribe = vi.fn();
    onAuthStateChangedMock.mockImplementation((_auth, cb) => {
      authCallback = cb;
      return unsubscribe;
    });
    signOutMock.mockResolvedValue(undefined);

    const { unmount } = render(
      <AdminAuthGate>
        <ProtectedChild />
      </AdminAuthGate>
    );

    expect(screen.getByTestId("admin-auth-loading")).toBeInTheDocument();
    expect(onAuthStateChangedMock).toHaveBeenCalledWith(
      mockAuth,
      expect.any(Function)
    );

    act(() => {
      authCallback({ uid: "admin-1", email: "nadmez@gmail.com" });
    });

    expect(screen.getByTestId("protected-content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Çıkış" }));
    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledWith(mockAuth);
    });
    expect(screen.getByTestId("admin-login-form")).toBeInTheDocument();

    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("renders AdminLoginPage when onAuthStateChanged reports null user", () => {
    onAuthStateChangedMock.mockImplementation((_auth, cb) => {
      cb(null);
      return vi.fn();
    });

    render(
      <AdminAuthGate>
        <ProtectedChild />
      </AdminAuthGate>
    );

    expect(screen.getByTestId("admin-login-form")).toBeInTheDocument();
  });
});

describe("AdminLoginPage (Firebase Auth)", () => {
  it("renders email and password inputs when VITE_FIREBASE_ADMIN_EMAIL is unset and signs in via signInWithEmailAndPassword", async () => {
    vi.stubEnv("VITE_FIREBASE_ADMIN_EMAIL", "");
    signInWithEmailAndPasswordMock.mockResolvedValue({ user: { uid: "1" } });
    const onSuccess = vi.fn();

    render(<AdminLoginPage onSuccess={onSuccess} />);

    fireEvent.change(screen.getByTestId("admin-email"), {
      target: { value: "nadmez@gmail.com" },
    });
    fireEvent.change(screen.getByTestId("admin-password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByTestId("admin-login-submit"));

    await waitFor(() => {
      expect(signInWithEmailAndPasswordMock).toHaveBeenCalledWith(
        mockAuth,
        "nadmez@gmail.com",
        "secret123"
      );
    });
    expect(onSuccess).toHaveBeenCalled();
  });

  it("uses VITE_FIREBASE_ADMIN_EMAIL in password-only mode when configured", async () => {
    vi.stubEnv("VITE_FIREBASE_ADMIN_EMAIL", "nadmez@gmail.com");
    signInWithEmailAndPasswordMock.mockResolvedValue({ user: { uid: "1" } });
    const onSuccess = vi.fn();

    render(<AdminLoginPage onSuccess={onSuccess} />);

    expect(screen.queryByTestId("admin-email")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("admin-password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByTestId("admin-login-submit"));

    await waitFor(() => {
      expect(signInWithEmailAndPasswordMock).toHaveBeenCalledWith(
        mockAuth,
        "nadmez@gmail.com",
        "secret123"
      );
    });
    expect(onSuccess).toHaveBeenCalled();
  });
});
