# Firebase Spark + RTDB Geçiş Planı (`catalog-site`)

Bu dosya, `catalog-site` projesini Node.js sunucusundan çıkarıp **Firebase Spark ($0) + Realtime Database (RTDB) + Firebase Authentication + Cloudflare Pages** mimarisine geçirmek için hazırlanmış tam uygulama planıdır.

---

## Mimari Özet

- **Veritabanı (Firebase RTDB - Spark $0 Planı):**
  - `/catalogVersion` → `"2026-12-06T14:00:00.000Z"` (~30 byte)
  - `/catalog` → `public/data/catalog.json` içeriğinin tamamı (~1.15 MiB)
- **Ziyaretçi Önbelleği (IndexedDB + Sürüm Kontrolü):**
  1. Tarayıcı IndexedDB'den `{ version, catalog }` okunur.
  2. RTDB'den yalnızca `/catalogVersion.json` (~30 byte) çekilir.
  3. `cached.version === remoteVersion` ise katalog hiç indirilmeden IndexedDB'den sunulur (`staleTime: Infinity`).
  4. Sürüm farklıysa veya önbellek boşsa `/catalog.json` indirilir, IndexedDB'ye kaydedilir ve render edilir.
- **Yönetici Paneli (`/admin`):**
  - `firebase/auth` (Email/Password) ile giriş yapılır.
  - `src/admin/api.js` içindeki `adminFetch()`, Node.js API'sine gitmek yerine `src/data/catalog-validation.js` ve `src/data/sample-catalog.js` içindeki saf JS fonksiyonlarını tarayıcıda çalıştırır.
  - Değişiklik sonrası `version = new Date().toISOString()` damgalanır ve `auth.currentUser.getIdToken()` ile tek bir atomik `PATCH <RTDB_URL>/.json?auth=<idToken>` isteği atılır, ardından IndexedDB güncellenir.
- **Not:** `firebase/database` (WebSocket) yerine doğrudan RTDB REST API (`fetch`) kullanılır; böylece bundle küçük kalır ve Spark planındaki 100 eşzamanlı bağlantı limiti tüketilmez.

---

## Tamamlanan Adım

- **Faz 1 (Firebase Console Kurulumu):** Proje oluşturuldu, Authentication (Email/Password) ve admin kullanıcısı açıldı, Realtime Database oluşturuldu, Web App `firebaseConfig` ve `databaseURL` alındı.

---

## Faz 2: `catalog.json` Verisini Aktarma ve Güvenlik Kuralları

### 2.1 Tek Parça İçe Aktarma Dosyası Oluşturma

Proje kök dizininde aşağıdaki komutu çalıştırarak `/tmp/rtdb-seed.json` dosyasını üretin:

```bash
node -e '
const fs = require("fs");
const catalog = JSON.parse(fs.readFileSync("public/data/catalog.json", "utf8"));
const seed = {
  catalogVersion: catalog.version || new Date().toISOString(),
  catalog,
};
fs.writeFileSync("/tmp/rtdb-seed.json", JSON.stringify(seed));
console.log("Wrote /tmp/rtdb-seed.json with version:", seed.catalogVersion);
'
```

### 2.2 Firebase RTDB'ye İçe Aktarma

1. **Firebase Console → Build → Realtime Database → Data** sekmesine gidin.
2. Kök düğümün sağındaki **⋮** menüsünden **Import JSON** seçin.
3. `/tmp/rtdb-seed.json` dosyasını yükleyin ve kök altında `catalogVersion` ile `catalog` anahtarlarının oluştuğunu doğrulayın.

### 2.3 RTDB Güvenlik Kuralları

Realtime Database → **Rules** sekmesine aşağıdaki kuralları yapıştırıp **Publish** edin (`YOUR_ADMIN_UID` yerine admin kullanıcınızın UID değerini yazın):

```json
{
  "rules": {
    "catalogVersion": {
      ".read": true,
      ".write": "auth != null && auth.uid === 'YOUR_ADMIN_UID'"
    },
    "catalog": {
      ".read": true,
      ".write": "auth != null && auth.uid === 'YOUR_ADMIN_UID'"
    }
  }
}
```

---

## Faz 3: Frontend Kalıcılık ve Önbellek Katmanı (`src/`)

### 3.1 Paket Kurulumu ve `.env`

```bash
pnpm add firebase
```

`.env` (ve şablon olarak `.env.example`) dosyasına aşağıdaki değişkenleri ekleyin:

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_DATABASE_URL=https://your-project-default-rtdb.europe-west1.firebasedatabase.app
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_APP_ID=your_app_id

# İsteğe bağlı: /admin girişinde sadece parola alanı kullanmak isterseniz
# VITE_FIREBASE_ADMIN_EMAIL=admin@yourdomain.com
```

### 3.2 `src/lib/firebase.js` Oluşturma

```js
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const RTDB_URL = (
  import.meta.env.VITE_FIREBASE_DATABASE_URL || ""
).replace(/\/+$/, "");

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
```

### 3.3 `src/lib/catalog-cache.js` Oluşturma

```js
const DB_NAME = "catalog-site-cache";
const STORE_NAME = "catalog";
const CACHE_KEY = "current";

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedCatalog() {
  try {
    const db = await openDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(CACHE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedCatalog(version, catalog) {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({ version, catalog }, CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Depolama kotası veya gizli sekme hatalarını yoksay
  }
}
```

### 3.4 `src/hooks/use-products.js` Güncellemesi

`catalogQueryOptions()` fonksiyonunu sürüm kontrollü IndexedDB önbelleği kullanacak şekilde güncelleyin (`RTDB_URL` tanımlı değilse yerel `/data/catalog.json` yoluna düşsün):

```js
import { RTDB_URL } from "@/lib/firebase";
import { getCachedCatalog, setCachedCatalog } from "@/lib/catalog-cache";

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch ${url}: HTTP ${response.status} ${response.statusText || ""}`.trim()
    );
  }
  return response.json();
}

export function catalogQueryOptions() {
  return {
    queryKey: ["catalog"],
    staleTime: Infinity,
    queryFn: async () => {
      if (!RTDB_URL) {
        const json = await fetchJson(apiUrl(API_CATALOG_PATH));
        return indexCatalog(json);
      }

      const [cached, remoteVersion] = await Promise.all([
        getCachedCatalog(),
        fetchJson(`${RTDB_URL}/catalogVersion.json`).catch(() => null),
      ]);

      if (
        cached?.catalog &&
        cached?.version &&
        remoteVersion &&
        cached.version === remoteVersion
      ) {
        return indexCatalog(cached.catalog);
      }

      const json = await fetchJson(`${RTDB_URL}/catalog.json`);
      const version =
        remoteVersion || json?.version || new Date().toISOString();
      await setCachedCatalog(version, json);
      return indexCatalog(json);
    },
  };
}
```

---

## Faz 4: Admin Kimlik Doğrulama ve Mutasyonların Uyarlanması

### 4.1 `src/components/admin/AdminAuthGate.js`

- `adminFetch(ADMIN_SESSION_PATH)` yerine `onAuthStateChanged(auth, ...)` kullanın.
- `logout()` içinde `await signOut(auth)` çağırın.

### 4.2 `src/pages/admin/AdminLoginPage.js`

- `signInWithEmailAndPassword(auth, email, password)` kullanın.
- Parola-tek başına giriş isteniyorsa `VITE_FIREBASE_ADMIN_EMAIL` değerini kullanın; aksi halde e-posta + parola alanı sunun.

### 4.3 `src/admin/api.js` (Firebase RTDB Adaptörü)

`adminFetch(path, options)` içindeki tüm `/api/admin/*` uç noktalarını istemci tarafında işleyin:

- `GET /api/admin/catalog` → `${RTDB_URL}/catalog.json` adresinden oku.
- Mutasyonlar için mevcut kataloğu okuyup `src/data/catalog-validation.js` (`validateAndNormalizeCatalog`, `replaceSiteSettings`, `createEmptyCatalog`, `addCategory`, `updateCategory`, `removeCategory`, `addAttribute`, `updateAttribute`, `removeAttribute`, `addProduct`, `updateProduct`, `removeProduct`) ve `src/data/sample-catalog.js` (`createSampleCatalog`) fonksiyonlarını çalıştırın:
  - `PUT /api/admin/catalog`
  - `PUT /api/admin/site-settings`
  - `POST /api/admin/reset` (`mode === "sample" ? createSampleCatalog() : createEmptyCatalog()`)
  - `POST /api/admin/categories`, `PUT /api/admin/categories/:id`, `DELETE /api/admin/categories/:id`
  - `POST /api/admin/attributes`, `PUT /api/admin/attributes/:slug`, `DELETE /api/admin/attributes/:slug`
  - `POST /api/admin/products`, `PUT /api/admin/products/:id`, `DELETE /api/admin/products/:id`
- Doğrulama başarısız olursa `error.status = 400` ile hata fırlatın.
- Başarılı mutasyonda:
  1. `const version = new Date().toISOString(); nextCatalog.version = version;`
  2. `const token = await auth.currentUser?.getIdToken();`
  3. `PATCH ${RTDB_URL}/.json?auth=${encodeURIComponent(token)}` ile `{ catalogVersion: version, catalog: nextCatalog }` yazın.
  4. `await setCachedCatalog(version, nextCatalog)` ile yerel IndexedDB önbelleğini güncelleyin.

### 4.4 `src/components/admin/AdminImageModal.js`

- Sunucu `/api/admin/upload` ve `/api/admin/image-from-url` uç noktaları kaldırıldığı için, harici `https://...` görsel URL'lerini veya `public/assets/...` altındaki mevcut göreli yolları doğrudan `onSaved(value)` ile ürünün `images` dizisine kaydedecek şekilde sadeleştirin.

### 4.5 Testlerin Güncellenmesi

Aşağıdaki test dosyalarını yeni Firebase Auth / RTDB / `AdminImageModal` davranışına göre güncelleyip `pnpm test` komutunun hatasız geçtiğini doğrulayın:

- `src/hooks/phase-3-hooks-and-preview.test.js`
- `src/components/admin/admin-image-modal.test.js`
- `src/pages/admin/admin-*.test.js`

---

## Faz 5: Kullanılmayan Node Sunucusunun Temizlenmesi (İsteğe Bağlı)

Doğrulama tamamlandıktan sonra:

1. `vite.config.mjs` içinden `catalogDevApi()` eklentisini ve `./server/*` importlarını kaldırın.
2. `package.json` içinden `"start": "node server/index.js"` betiğini kaldırın.
3. İsterseniz `server/` klasörünü ve `src/server/catalog-api.test.js` dosyasını silin (veya ayrı bir git dalında arşivleyin).

---

## Faz 6: Frontend Yayına Alma ($0 — Cloudflare Pages)

1. SPA yönlendirmesi için `public/_redirects` dosyasını oluşturun:
   ```text
   /* /index.html 200
   ```
2. Yerelde derleme kontrolü yapın:
   ```bash
   pnpm build && pnpm preview
   ```
3. GitHub/GitLab'a gönderip **Cloudflare Pages** üzerinde projeyi bağlayın:
   - **Build command:** `pnpm build`
   - **Build output directory:** `dist`
   - **Environment variables:** Tüm `VITE_FIREBASE_*` değişkenlerini ekleyin.
4. Canlı ortamda **DevTools → Network** sekmesinden sayfa yenilemelerinde yalnızca `catalogVersion.json` (~30 byte) çekildiğini ve `/admin` üzerinden yapılan güncellemede kataloğun anında yenilendiğini doğrulayın.
