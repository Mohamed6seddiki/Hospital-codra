# Sijil frontend

Staff-facing frontend for the DevFest Algiers 2026 hospital challenge. React + Vite + Tailwind, installable as a PWA, English only. Follows `FRONTEND_DESIGN.md`.

This build runs against a **mock hospital instance** inside the browser (`src/lib/store.jsx`), so the whole demo works with no backend. All data is synthetic.

The app can also sign in to the real **hospital node** backend (`apps/node`): the login screen has a "Hospital node (API)" tab with the seeded accounts (`clerk1`, `doctor1`, `labtech1`, `pharma1`, `radio1`, `surgery1`, `admin1`, password `Demo#2026`). When signed in via the API, the top status bar shows live node health (hash-chain status, event-queue depth, disabled modules, read-only lock) polled from `GET /api/v1/system/health`.

## Run

```bash
npm install
npm run dev        # development, http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build
```

### Connecting to the backend

In development, the Vite dev server proxies `/api` to `http://localhost:3000` (see `vite.config.js`), so start the node first:

```bash
npm run dev --workspace=apps/node   # or: docker compose up
```

In production, set `VITE_API_BASE` to the node's origin (e.g. `http://host:3000`) at build time. The REST client lives in `src/lib/api.js` (JWT bearer auth, all `/api/v1` endpoints); the store exposes the session as `backend` (`token`, `role`, `online`, `health`).

Fonts and icons are bundled. Nothing is loaded from the internet at runtime.

## Demo accounts (password: `demo`)

| Account | Use it to |
|---|---|
| Dr. Amine B. (doctor) | Create referrals, add notes, order tests |
| Dr. Leila R. (lab verifier) | Verify and release lab results |
| Yacine T. (lab technician) | Enter results (cannot release) |
| Nadia H. (admissions) | Admission, beds, accept incoming referrals, resolve identity dispute |
| Karim M. (pharmacist) | Dispense with first-expired-first-out |
| Hakim Z. (limited partner) | See access denied and the logged attempt |
| Rachid A. (admin, code `123456`) | Network, sync, audit, backup |

## Reproduce the drill

Open **Demo console** (link in the yellow banner).

1. Normal agreement: Dr. Leila R. releases the creatinine result. Dr. Amine B. opens referral `R-2026-014`, attaches the result, sends it to Hospital B. It turns Final, then Hospital B accepts.
2. Denied access: sign in as Hakim Z., open the full patient file. It is denied. Rachid A. sees it in Audit.
3. Isolation: in the console, cut external access and stop the laboratory service. Add a note and a lab order. They show **Waiting for peers** and queue in Sync. Peer-origin records show **Last verified**.
4. Recovery: restore both. The sync summary shows sent, duplicates created (0) and the repeated delivery that was ignored. Resolve the identity dispute in Sync.
5. Verify the audit log in Audit. Use **Reset demo data** to start again.

## Structure

```
src/lib/store.jsx   mock instance: agreement rules, outbox, reconciliation, audit + backend session
src/lib/api.js      REST client for the hospital node (JWT auth, /api/v1 endpoints)
src/lib/audit.js    append-only hash-chained audit log + verification
src/lib/perms.js    roles and permissions (UI hides or disables; backend must enforce)
src/lib/seed.js     synthetic fixtures
src/components/     TrustEdge, StateChip, layout, node bar
src/pages/          one screen per operation
```

## Connecting the backend

Every shared entry must carry `{ id, version, origin, author, authorRole, at, state, detail, verifiedAt }` where `state` is `final | pending | held | stale | disputed | local`. The UI never infers trust state itself, except marking peer-origin copies `stale` when that peer is unreachable. Replace each function in `actions` with an API call and drive `net`, `outbox` and `sync` from the node's own status endpoint.

## Known limits of this build

- Consensus, peers and the outbox are simulated in the browser to show the interface behaviour. They are not a protocol implementation.
- Authentication and roles are demo-only in mock mode. Real enforcement belongs in the backend (the API tab uses the node's real JWT auth and RBAC).
- The clinical pages (admission, beds, lab, pharmacy, …) still operate on the in-browser mock store; only login and the status bar are wired to the REST API so far.
- Imaging shows report text and a link; there is no DICOM viewer.
