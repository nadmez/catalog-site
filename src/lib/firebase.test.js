import { afterEach, describe, expect, it, vi } from "vitest";

const mockApp = { name: "[DEFAULT]" };
const mockAuth = { currentUser: null };
const initializeAppMock = vi.fn(() => mockApp);
const getAuthMock = vi.fn(() => mockAuth);

vi.mock("firebase/app", () => ({
  initializeApp: initializeAppMock,
}));

vi.mock("firebase/auth", () => ({
  getAuth: getAuthMock,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  initializeAppMock.mockClear();
  getAuthMock.mockClear();
});

describe("src/lib/firebase.js", () => {
  it("initializes Firebase app and auth from VITE_FIREBASE_* env vars and strips trailing slashes from RTDB_URL", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "test-api-key");
    vi.stubEnv("VITE_FIREBASE_AUTH_DOMAIN", "demo.firebaseapp.com");
    vi.stubEnv(
      "VITE_FIREBASE_DATABASE_URL",
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app///"
    );
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "demo-project");
    vi.stubEnv("VITE_FIREBASE_APP_ID", "1:123:web:abc");

    const { auth, RTDB_URL, getRtdbUrl } = await import("@/lib/firebase");

    expect(initializeAppMock).toHaveBeenCalledWith({
      apiKey: "test-api-key",
      authDomain: "demo.firebaseapp.com",
      databaseURL:
        "https://demo-default-rtdb.europe-west1.firebasedatabase.app///",
      projectId: "demo-project",
      appId: "1:123:web:abc",
    });
    expect(getAuthMock).toHaveBeenCalledWith(mockApp);
    expect(auth).toBe(mockAuth);
    expect(RTDB_URL).toBe(
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app"
    );
    expect(getRtdbUrl()).toBe(
      "https://demo-default-rtdb.europe-west1.firebasedatabase.app"
    );
  });

  it("returns empty string for RTDB_URL and null auth when Firebase env vars are unset", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "");
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "");

    const { auth, RTDB_URL, getRtdbUrl } = await import("@/lib/firebase");

    expect(initializeAppMock).not.toHaveBeenCalled();
    expect(getAuthMock).not.toHaveBeenCalled();
    expect(auth).toBeNull();
    expect(RTDB_URL).toBe("");
    expect(getRtdbUrl()).toBe("");
  });
});
