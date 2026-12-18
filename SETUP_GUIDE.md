# KNR Group (Kinara Group) — Branch Web App Setup & Multi-Branch Guide

This application is a **zero-Node.js, mobile-first** HTML5 / CSS3 / Vanilla JavaScript + Firebase + Cloudinary web portal built for **KNR Group 1** and structured so you can clone or expand to **KNR Group 2**, **KNR Group 3**, and future branches cleanly.

---

## 1. File Structure

```text
knr-group-app/
├── index.html                 # Login & Role Router (Admin vs Manager)
├── manager.html               # Manager Profile, Cloudinary Photo Upload, Read-Only History
├── stock.html                 # Manager Read-Only Stock Catalog (3 Sections, Selling Price only)
├── daily-report.html          # Manager Daily Ops (Retail + Kinyozi + Charging, Submit & Lock)
├── admin.html                 # Owner Admin Dashboard (Kill-Switch, Overrides, Pricing, CSV/PDF)
├── firestore.rules            # Cloud Firestore Security Rules (enforces locks, kill-switch & cost privacy)
├── css/
│   └── styles.css             # Sleek dark-mode design system (#0F1115 / #161920, Gold #D4AF37, Emerald #10B981)
└── js/
    ├── config.js              # Firebase, Cloudinary, and Multi-Branch template configuration
    ├── public-catalog-seed.js # 87 public stock items (NO buying prices, NO expenses)
    ├── admin-seed.js          # Admin-only buying costs & suppliers (loaded ONLY on admin.html)
    ├── data-service.js        # Unified Firebase Auth/Firestore + Local Preview data service
    ├── auth-ui.js             # Auth guard, navigation shell, and Kill-Switch enforcement
    └── admin.js               # Owner Admin Dashboard controller
```

---

## 2. Firebase Setup (Authentication + Cloud Firestore)

1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project (e.g., `knr-group-hub`).
2. **Enable Authentication:**
   - Open **Build -> Authentication -> Sign-in method**.
   - Enable **Email/Password**.
   - Create two user accounts under **Users**:
     - Owner Admin: e.g. `owner@knrgroup.co.ke`
     - KNR Group 1 Manager (Denis Mutinda): e.g. `denis.mutinda@knrgroup.co.ke`
   - Copy each user's **User UID**.
3. **Create Cloud Firestore:**
   - Open **Build -> Firestore Database -> Create database** (Production mode).
   - Copy the contents of `firestore.rules` into the **Rules** tab and publish.
4. **Create User Profile Documents in Firestore (`users/{uid}`):**
   - For the **Owner Admin** (`users/<ADMIN_UID>`):
     ```json
     {
       "role": "admin",
       "name": "KNR Owner Admin",
       "branchId": "knr_group_1",
       "active": true
     }
     ```
   - For **Denis Mutinda** (`users/<MANAGER_UID>`):
     ```json
     {
       "role": "manager",
       "name": "Denis Mutinda",
       "phone": "+254740718433",
       "branchId": "knr_group_1",
       "photoUrl": "",
       "active": true
     }
     ```
5. **Paste Firebase Web Config into `js/config.js`:**
   - In Firebase **Project Settings -> Your apps -> Web app**, copy `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId` into `KNR_CONFIG.firebase` in `js/config.js`.
6. **Seed the 87 Inventory Items:**
   - Sign in as **Owner Admin** (`admin.html`), open the **Service Rates & Setup** tab, and click **Seed / Reset Branch Inventory (87 Items)**.
   - Next, open **Stock, Costs & Selling Prices** to set Selling Prices (KES) for each item (or use the **Quick Markup % -> Fill Unpriced** helper).

---

## 3. Cloudinary Unsigned Upload Setup

1. Log into your Cloudinary Console (`cloud_name: duuqawuka`).
2. Go to **Settings -> Upload -> Upload presets -> Add upload preset**.
3. Set **Signing Mode** to **Unsigned** (e.g. preset name `knr_manager_avatars`).
4. Paste that preset name into `KNR_CONFIG.cloudinary.uploadPreset` in `js/config.js`.
5. Manager photos uploaded on `manager.html` are saved to `knr_group_1/managers/<uid>`, stored at `users/<uid>.photoUrl`, and rendered with `c_thumb,g_face,w_200,h_200,f_auto,q_auto`.

---

## 4. Cloning for KNR Group 2, KNR Group 3, and Future Branches

1. Duplicate the `knr-group-app/` folder (e.g. `knr-group-2/`) or deploy to a separate subdomain/path (e.g. `/branch-2/`).
2. In the new copy's `js/config.js`:
   - Update `activeBranchId: "knr_group_2"`.
   - Add the `knr_group_2` entry under `BRANCHES_REGISTRY` with the new branch name, manager name, phone, and `cloudinaryFolder: "knr_group_2/managers"`.
3. In Firebase Auth & Firestore:
   - Create the new manager login and `users/<NEW_UID>` document with `"role": "manager"` and `"branchId": "knr_group_2"`.
4. You can keep using **one single `admin.html`** across all branches: register `knr_group_2` using **+ Add Branch** in `admin.html` and switch between **KNR Group 1**, **KNR Group 2**, and **KNR Group 3** from the top dropdown.

---

## 5. Security & Privacy Guarantees

- **Zero Expenses Exposure:** No expenses sheet, collection, or UI exists anywhere in the application.
- **Hidden Buying Prices:** Buying costs and suppliers are stored exclusively in `branches/{branchId}/inventory_costs/{itemId}` (protected by `allow read, write: if isAdmin();` in `firestore.rules`) and `js/admin-seed.js` (never imported on Manager HTML pages).
- **Daily Report Lock:** Once the manager taps **Submit Daily Report & Lock**, `status` is set to `"submitted_locked"` and Firestore rules reject any manager `update` or `delete` on `daily_reports/{dateKey}`. Only the Owner Admin can edit/override and auto-reconcile stock deltas.
