# Frontend Design Specification

**Project:** Resilient Hospital Infrastructure for Algeria (DevFest Algiers 2026, GDG Algiers)
**Product working name:** *Sijil* (a record that stays true when the network doesn't)
**Language:** English only
**Stack:** React + Vite + Tailwind CSS, installable PWA, local-first
**Demo journey:** Inter-hospital referral with the lab result needed for the transfer

---

## 1. Design brief

### 1.1 Subject and audience
A staff-facing hospital system. One hospital instance runs on its own hardware inside the hospital and joins a peer network of other hospitals. The people using it are:

| Role | Where they work | What they need in under 5 seconds |
|---|---|---|
| Admissions clerk | Front desk, shared PC | Is this the right patient? Is there a bed? |
| Doctor | Ward, tablet or PC | What changed since I last looked? What is waiting on me? |
| Nurse | Ward, tablet | Vitals entry, pending meds, handover |
| Pharmacist / lab tech / radiology tech | Unit workstation | Queue of requests, stock, what to release |
| Surgery coordinator | Theatre office | Room readiness, schedule, handover |
| Hospital admin / security officer | Office | Peers, audit trail, outages |
| Receiving admissions (other hospital) | Peer hospital desk | Is the referral complete, and can I trust the lab result? |

### 1.2 The primary job of the interface
Staff must always know **which version of a fact they can rely on**. Most of this design exists to make that visible without making staff think about distributed systems.

### 1.3 Conditions the design must survive (from the challenge criteria)
- **Autonomy:** works with no internet, no cloud fonts, no external identity provider, no CDN. Everything is bundled and served from the hospital instance.
- **Alignment:** low-end devices, slow LAN, night shifts, mixed digital literacy, high interruption rate. Large touch targets, plain words, no jargon on screen.
- **Safety:** every access is audited, and the UI says so honestly (staff see that access is logged).
- **Demo:** judges will cut the network and stop instances live. The UI must make isolation, queueing and recovery *visible in about two seconds*.

---

## 2. Design plan

### 2.1 Concept in one sentence
A calm, pale, paper-like clinical interface where **every shared fact wears its trust state on its edge**, so isolation and recovery are legible at a glance.

### 2.2 The one memorable element: the Trust Edge
Every entry in a shared patient file (note, lab result, referral, bed assignment) has a 4px vertical edge on its left. The edge *is* the sync/consensus state. It is the only strongly stylized element in the product; everything else stays quiet.

| State | Edge treatment | Label shown | Meaning |
|---|---|---|---|
| **Final** | Solid teal | "Agreed by 3 of 4 hospitals" | Committed by quorum; safe to rely on |
| **Pending agreement** | Dashed teal, slow marching dashes (reduced-motion: static) | "Waiting for peers" | Saved locally, queued for consensus |
| **Held** | Solid amber with a notch | "Held: needs confirmation" | Cannot be safely confirmed offline; blocked from clinical action |
| **Stale** | Diagonal hatch, grey | "Last verified 14:02" | Copy from a peer, may be out of date |
| **Disputed** | Split edge, red and ink | "Two versions: review" | Conflicting update or identity |
| **Local only** | Thin solid grey | "Stays in this hospital" | Never shared by design |

Rules:
1. State is never encoded by color alone. Edge pattern, label text and an icon always appear together (colour-blind and greyscale safe).
2. The label always carries a timestamp or count, never just a word.
3. The same six states are used everywhere: records, requests, stock snapshots, bed counts.

### 2.3 Color tokens

Deliberately away from cream-and-terracotta and dark-with-neon defaults. The palette is cool "ward porcelain" with a deep sea-teal and strict signal colors reserved for state.

| Token | Hex | Use |
|---|---|---|
| `porcelain` | `#F2F6F6` | App background |
| `paper` | `#FFFFFF` | Cards, entries |
| `mist` | `#E3ECEC` | Dividers, table stripes, input fills |
| `slate` | `#17282D` | Primary text (contrast 14:1 on porcelain) |
| `slate-soft` | `#4A5E64` | Secondary text (contrast 6.4:1) |
| `sea` | `#0B5A63` | Primary actions, Final edge, focus accents |
| `sea-deep` | `#083F46` | Pressed states, header band |
| `amber-hold` | `#A86400` | Held, warnings (text on paper: 4.9:1) |
| `alarm` | `#B3261E` | Disputed, critical, destructive |
| `verified` | `#2E7D4F` | Success confirmations only |
| `stale-grey` | `#8A9A9E` | Stale hatch |

Dark mode is **not** in scope. Wards are lit; a single well-tuned light theme is better for the demo and for consistency. A high-contrast toggle is included (see Accessibility).

### 2.4 Typography
One family, chosen for legibility under stress: **Atkinson Hyperlegible Next** (UI and body) with **Atkinson Hyperlegible Mono** for identifiers and hashes only. Both are open-source and **self-hosted** from `/public/fonts` (no Google Fonts request, required for offline).

| Role | Size / line-height | Weight | Notes |
|---|---|---|---|
| Patient name (page title) | 32 / 38 | 800 | The largest text in the product |
| Screen title | 24 / 30 | 700 | |
| Section title | 18 / 24 | 700 | Sentence case |
| Body | 16 / 24 | 400 | Minimum size everywhere; never below 14 |
| Dense table | 15 / 22 | 400 | Tabular numerals on |
| Meta / timestamps | 14 / 20 | 500 | `slate-soft` |
| Identifier | 14 / 20 | 500 mono | Encounter IDs, event IDs, hashes |

Rules: sentence case everywhere. No all-caps labels. No letter-spaced eyebrows. Line length capped at 70 characters in notes. Numbers use tabular figures so columns of vitals and stock align.

### 2.5 Layout concept

```
┌────────────────────────────────────────────────────────────────────┐
│ Node bar:  ● Hospital A (this site)   Network: 3 of 4 peers  ⟲ 2 queued │
├───────────┬────────────────────────────────────────────────────────┤
│ Work rail │  Screen title                          [primary action] │
│  Admission│  ───────────────────────────────────────────────────── │
│  Beds     │  Main work area (left aligned)          │ Context panel │
│  Surgery  │                                         │ (patient file │
│  Pharmacy │                                         │  summary,     │
│  Lab      │                                         │  who/when)    │
│  Radiology│                                         │               │
│  Referrals│                                         │               │
│  Network  │                                         │               │
│  Audit    │                                         │               │
└───────────┴────────────────────────────────────────────────────────┘
```

- **Left-aligned everything.** No centered body content, except the login card.
- **Node bar** is always visible. It is the honest status of *this* hospital instance: site name, peers reachable, queued changes, last sync time.
- **Work rail** shows only what the signed-in role may open; a unit staff member sees their unit's queue first.
- **Context panel** (right, 320px, collapsible on tablets) shows the patient file summary and the last 3 changes with author and origin.
- Tablet (≥768px): rail collapses to icons plus labels on tap. Mobile (<640px): bottom tab bar for the 4 most-used screens; used only for nurse and doctor quick views.

### 2.6 Principles
1. **Trust is visible.** Edge, label, timestamp on every shared fact.
2. **Never block essential work silently.** If something is held, say why and what the user can still do.
3. **Offline is a normal mode, not an error page.** No full-screen "no connection" states; only the Node bar changes and affected items get their labels.
4. **One primary action per screen.** Secondary actions are text buttons.
5. **Plain words.** "Waiting for peers", not "pending replication". "Two versions", not "write conflict".
6. **Spend boldness in one place.** The Trust Edge. Radii are small and consistent (6px cards, 4px inputs); shadows are used only to lift menus and dialogs.

### 2.7 Plan review (against the brief)
Checked the first draft against generic defaults and changed:
- The first draft used a dark ops-console for the Network screen to feel "distributed". Removed: it broke the "one calm product" principle and the user selected calm clinical. The Network screen uses the same light theme with the Trust Edge vocabulary.
- The first draft had a numbered stepper for the referral. Kept the stepper **only** on the Referral screen because the referral is a true sequence (create, send, accept, results, transfer, complete). Not used anywhere else.
- Removed a hero stat strip on the dashboard (generic big-number tiles). Replaced with a **work queue** that lists what needs action now, since that is the staff's job.
- Removed gradient washes and card-per-everything layouts. Tables and lists are used for dense data; cards only for patient-file entries.

---

## 3. Information architecture

```
/login                       Local sign-in (hospital instance only)
/                            Work queue (role-aware home)
/admission                   Find or register patient, record admission
/admission/:encounterId      Encounter handover and schedule
/beds                        Bed board, transfers, discharge
/patients/:id                Shared patient file
/surgery                     Schedule, room readiness, post-op handover
/pharmacy                    Requests, stock, dispensing
/lab                         Orders, specimens, verify and release
/radiology                   Requests, schedule, reports
/emergency                   Intake and triage (added operation)
/maternity                   Delivery and neonatal handoff (added operation)
/referrals                   Outgoing and incoming referrals
/referrals/:id               Referral detail with lab result attached
/network                     Peers, consensus status, copies held
/sync                        Outbox, retries, reconciliation, disputes
/audit                       Access and change history
/admin                       Users, roles, peers, keys, backups
/demo                        Demo console (only when DEMO_MODE=true)
```

Core operations listed in the challenge (admission, beds, surgery, pharmacy, laboratory, radiology) each get a full screen. Emergency intake and maternity are listed as **additional operations**, kept minimal in the first build.

---

## 4. Screen specifications

### 4.1 Login
- Local credentials only (no external identity provider). Username, password, and a one-time code field that appears only when the account has it enabled.
- Below the form, one line states the mode: "Signed in to Hospital A. Works without internet."
- Session lock after 5 minutes of inactivity with a quick PIN re-entry (staff leave workstations constantly).
- Failure copy: "Username or password is wrong. After 5 tries this account locks for 10 minutes." (No hint on which was wrong.)

### 4.2 Work queue (home)
A single list of things that need a human now, sorted by urgency then age.

| Column | Content |
|---|---|
| Item | "Lab result ready to release: Patient 1024" |
| Owner | Who it is waiting on |
| Age | "12 min" |
| State | Trust Edge chip |
| Action | One button ("Release", "Accept", "Review") |

Empty state: "Nothing waiting for you. New requests appear here." Filters: mine, my unit, all.

### 4.3 Admission
1. **Find first.** A single search box (name, national ID, phone, patient ID). Results show partial identity only (initials plus birth year) until the user opens one, and opening is audited.
2. **No match:** "Register new patient" opens a short form: name, birth date, sex, contact, emergency contact. Required fields only; the rest is skippable.
3. **Possible duplicate:** inline notice with the candidate and the matching fields. Actions: "This is the same person" / "Different person". If a peer holds a similar identity, the notice reads "A peer hospital has a similar record. Link after verification." and the decision is marked **Disputed** until agreed.
4. **Record admission:** ward, bed, responsible team, reason. The **Hand over** button assigns the encounter to the care team and notifies them.

### 4.4 Bed board
- Grid of wards; each bed is a compact tile: bed label, occupant initials, status (free, occupied, cleaning, reserved), time in bed.
- Drag a patient to a bed on tablets/desktops; a **Move** menu on every tile as the non-drag alternative.
- Discharge opens a short checklist (summary written, prescriptions released, follow-up booked).
- Bed counts that a *peer* reports (for transfers) are labelled **Stale** with "Last verified" time. Local counts are always live.

### 4.5 Surgery
- Day schedule (rooms as rows, hours as columns). Each case shows readiness chips: consent, pre-op labs, blood, instruments, anesthesia.
- Room readiness: ready, in use, cleaning, blocked (with reason).
- **Post-op handover** form: procedure done, complications, instructions, receiving team. Submitting creates a Final-pending entry in the patient file.

### 4.6 Pharmacy
- Left: request queue. Right: selected request with stock lookup.
- Stock table: item, batch, expiry, quantity. Batches are sorted by earliest expiry; the first batch is preselected (first-expired-first-out), and picking another needs a reason.
- Fulfilment status is a plain sequence visible to care staff: received, checked, ready, dispensed.
- **Offline:** dispensing continues against local stock. Peer stock figures are Stale and cannot be used to promise availability.

### 4.7 Laboratory
- Orders list with specimen state: ordered, collected, received, in analysis, result entered, verified, released.
- Barcode/ID field is always focused on the receiving screen (technicians scan constantly).
- **Verify and release** requires a second role action: the technician enters, an authorized verifier releases. The release button shows who must act if the current user cannot.
- Rejected specimen: reason required; request returns to the care team with the reason visible.

### 4.8 Radiology
- Requests and exam schedule, status chips (requested, scheduled, in progress, reported).
- Report viewer is text first. Images open in a basic viewer or as a link to the imaging summary; large images are never auto-downloaded (slow links).

### 4.9 Shared patient file
The most important screen.

- **Header:** patient name (largest text), age, sex, patient ID in mono, allergy banner (always visible when present), identity confidence ("Verified at 2 hospitals").
- **Timeline** of entries, newest first, filterable by type (notes, results, referrals, care events, medications).
- **Entry card:**
  - Trust Edge on the left
  - Title and content
  - Provenance line: **Origin hospital, author and role, version number, time** ("Hospital A, Dr. Amine B., v3, 14:12")
  - Actions the current user is allowed: Correct, Add addendum
- **Corrections never overwrite.** Correcting creates v+1; the earlier version stays reachable via "History" and shows who changed it and why.
- **Local-only entries** carry the grey "Stays in this hospital" edge and are excluded from sharing by design.
- **Who may do what** is shown inline on hover/focus of the disabled button: "Only the treating doctor can correct this."

### 4.10 Referrals (the demo journey)
The referral is a genuine sequence, so a stepper is appropriate here.

Steps: **Create → Share → Accepted → Lab result attached → Transfer → Handed over**

**Sending side (Hospital A)**
1. Doctor creates the referral: reason, urgency, receiving hospital, summary.
2. The lab result needed for transfer is attached from the patient file. If the result is not yet released, the attach button is disabled with "Waiting for the lab to release this result."
3. Consent check shown before sending: "This shares the summary and the selected result with Hospital B. Logged."
4. Send. If offline: status becomes **Pending agreement** with "Will send when peers are reachable. You can keep working."

**Receiving side (Hospital B admissions)**
- Incoming referral shows sender, time, the shared summary, and the attached result with its Trust Edge and provenance.
- Actions: Accept, Ask for more information, Decline (reason required).
- Accepting opens pre-admission with a bed suggestion.

**Unauthorized access:** a user or peer without permission sees a single plain screen: "You don't have access to this record. This attempt was logged." No record details leak (not even the patient's name).

### 4.11 Network
Shows how the hospital relates to its peers without exposing protocol jargon.

- **Peer list:** each peer with role (hospital, clinic, lab, pharmacy), reachability, last contact, and its permission level (Full peer, Limited partner).
- **Agreement status:** "Quorum: 3 of 4 hospitals needed. Reachable now: 3." A small row of node markers, one per hospital, using solid/hollow/hatched fills (reachable, unreachable, stale).
- **Copies held:** a table of protected record copies this site stores for other hospitals (encrypted, with owner and last refresh). Answers "if Hospital C fails, where does its data live?"
- **Shared services:** lists any shared identity, routing or key service and its redundancy, matching the brief's single-point-of-failure requirement.
- Peer enrollment (admin only): shows a pairing code and the fingerprint to compare out-of-band.

### 4.12 Sync and reconciliation
- **Outbox:** table of queued changes (what, to whom, attempts, next retry, state).
- **After reconnection:** a progress line ("Sending 7 queued changes…") followed by a summary ("7 sent, 0 duplicates, 1 needs review").
- **Disputes list:** each item shows the two versions side by side with author, origin and time. Choose one, or merge manually. Either choice is recorded in the audit trail.
- Duplicates are removed silently but counted, so the summary can state "0 duplicates created".

### 4.13 Audit
- Filter by patient, user, action, hospital, date.
- Each row: who, role, what, which record, from where, when, and the reason if one was entered.
- Emergency "break-glass" access requires a typed reason and appears highlighted.
- Entries are append-only; the page shows an integrity check ("Audit log verified: no gaps") with the last check time.

### 4.14 Demo console (only in demo mode)
A separate, clearly marked page so judges can reproduce the failures:
- **Controls:** start/stop each hospital instance, cut external access, interrupt a department dependency (for example, lab service).
- **Live timers:** time since failure, time to recovery, queued change count.
- **Checklist** mirroring the challenge: what remained available, what was held, recovery duration, duplicates created (should be 0).
- A visible banner on every screen while demo mode is active: "Demo mode: synthetic data only."

---

## 5. Offline, isolation and recovery behavior in the UI

| Situation | What staff see | What still works | What is held |
|---|---|---|---|
| Internet cut | Node bar: "No outside network. Working locally." | All local departments, local patient file, local stock | Nothing locally; cross-hospital actions queue |
| Peers unreachable | Node bar: "Peers unreachable. 3 changes queued." | Local reads and writes | Referrals show Pending agreement |
| Department dependency down (e.g. lab) | Banner on dependent screens: "Lab is not responding. Orders are saved and will be sent." | Ordering continues; results from other sources | Result release from that lab |
| Peer data is old | Stale edge with last-verified time | Reading it, for orientation | Acting on it as current (blocked or warned) |
| Cannot be safely confirmed | Held edge with reason | Everything unrelated | The specific change, with the next step named |
| Reconnected | Progress line then summary | Everything | Only disputes needing a human |

Design rules:
- No modal blocks work because of connectivity.
- Held changes always name **who can resolve them and how**.
- The Node bar and the queue counter update within one second of a state change (local events, no polling a remote server).

---

## 6. Components

| Component | Notes |
|---|---|
| `NodeBar` | Site name, peers reachable, queue count, last sync; clickable to `/network` |
| `TrustEdge` | The 4px edge plus label chip; props: `state`, `detail`, `at` |
| `RecordEntry` | Card with TrustEdge, provenance line, allowed actions |
| `ProvenanceLine` | Origin, author, role, version, time |
| `StatusChip` | Icon, text, pattern; never color-only |
| `PatientHeader` | Name, demographics, allergy banner, identity confidence |
| `WorkQueueRow` | Item, owner, age, state, action |
| `BedTile` | Compact bed state with Move menu |
| `StockBatchRow` | Batch, expiry, quantity, first-expired-first-out marker |
| `SpecimenTimeline` | Lab specimen steps |
| `Stepper` | Referral only |
| `DisputeCompare` | Two versions side by side |
| `PeerRow`, `QuorumMeter` | Network screen |
| `AccessDenied` | Standard denial with logged notice |
| `Toast` | Same verb as the button ("Published" after "Publish") |

---

## 7. Content and tone
- Plain verbs, sentence case, active voice. Buttons name the action: "Release result", "Accept referral", "Send to Hospital B".
- Errors say what happened and what to do; they do not apologize or blame. Example: "Result can't be attached yet. The lab hasn't released it."
- Empty states invite an action: "No beds free in Surgery. Check Medicine or request a transfer."
- Never show raw technical terms to clinical staff (no "replication", "quorum", "idempotent"). The Network and Sync screens may show "quorum" with an inline plain-language explanation.

### Synthetic demo data
All records are synthetic and labelled. Use neutral names: Hospital A (Algiers), Hospital B (Blida), Hospital C (Setif), Hospital D (Oran); patient "Patient 1024". No real patient data is ever used in design, demo, screenshots or AI tools.

---

## 8. Accessibility and usability
- Contrast: text at least 4.5:1, state indicators at least 3:1 against their background.
- Touch targets at least 44×44px on tablet layouts.
- Visible keyboard focus: 3px `sea` ring with 2px offset on every interactive element.
- Full keyboard operation; skip link; logical order; ARIA live regions for the Node bar and sync summary.
- `prefers-reduced-motion`: the marching dashes on Pending agreement become static dashes; no other autonomous motion exists.
- High-contrast toggle (increases edge thickness to 6px and darkens secondary text).
- Forms: labels always visible (no placeholder-only), inline validation, and autosave drafts locally so a power cut doesn't lose a note.
- Large-text support up to 200% without horizontal scroll.

---

## 9. Performance and low-resource targets
- Target hardware: 4 GB RAM, dual-core CPU, 1366×768 screens, Chromium-based browser.
- Initial JS bundle under 250 KB gzipped, with route-level code splitting.
- All assets, fonts and icons bundled; zero third-party requests (verified in the privacy audit).
- Service worker caches the app shell and last-viewed records for the signed-in user, in encrypted local storage.
- Lists virtualized above 200 rows. Images lazy-loaded and never auto-loaded on slow links.
- Interaction budget: any local action responds in under 200 ms.

---

## 10. Motion
Only three motions exist:
1. **Pending agreement** edge dashes (slow, stops on reduced-motion).
2. **Sync summary** line that appears once after reconnection and fades after 8 seconds.
3. **Answer-to-action feedback**: dialogs open/close and toasts slide in within 150 ms in response to a user action.

No page-load choreography, scroll reveals, or hover animations on cards.

---

## 11. Frontend architecture

```
src/
  app/            routes, layout, role guards
  features/
    admission/ beds/ surgery/ pharmacy/ lab/ radiology/
    emergency/ maternity/ referrals/ patient-file/
    network/ sync/ audit/ admin/ demo/
  components/     TrustEdge, NodeBar, RecordEntry, ...
  lib/
    api/          typed client for the local hospital API
    offline/      IndexedDB store, outbox view, service worker
    fhir/         mappers for Patient, Encounter, ServiceRequest, DiagnosticReport
    auth/         session, role checks, inactivity lock
    format/       dates, identifiers
  styles/         tailwind.css, tokens.css
public/fonts/     self-hosted Atkinson Hyperlegible Next and Mono
```

**Tailwind tokens (excerpt)**

```js
// tailwind.config.js
export default {
  theme: {
    extend: {
      colors: {
        porcelain: '#F2F6F6', paper: '#FFFFFF', mist: '#E3ECEC',
        slate: { DEFAULT: '#17282D', soft: '#4A5E64' },
        sea: { DEFAULT: '#0B5A63', deep: '#083F46' },
        hold: '#A86400', alarm: '#B3261E', verified: '#2E7D4F', stale: '#8A9A9E',
      },
      fontFamily: {
        sans: ['"Atkinson Hyperlegible Next"', 'system-ui', 'sans-serif'],
        mono: ['"Atkinson Hyperlegible Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: { card: '6px', field: '4px' },
    },
  },
}
```

**Trust Edge CSS (excerpt)**

```css
.edge { border-left: 4px solid transparent; }
.edge-final   { border-left-color: #0B5A63; }
.edge-pending { border-image: repeating-linear-gradient(#0B5A63 0 6px, transparent 6px 10px) 1; }
.edge-held    { border-left-color: #A86400; }
.edge-stale   { border-image: repeating-linear-gradient(45deg, #8A9A9E 0 3px, transparent 3px 6px) 1; }
.edge-dispute { border-image: linear-gradient(#B3261E 50%, #17282D 50%) 1; }
.edge-local   { border-left-color: #8A9A9E; }
@media (prefers-reduced-motion: no-preference) {
  .edge-pending { animation: march 2s linear infinite; }
}
```

**Data contract assumptions** (to confirm with the backend team): every shared entry returns `{ id, version, origin_org, author, author_role, created_at, state, state_detail, last_verified_at }`; `state` is one of `final | pending | held | stale | disputed | local`. The UI derives labels only from these fields and never infers trust state itself.

---

## 12. Mapping to the judging criteria

| Criterion | Where the frontend demonstrates it |
|---|---|
| System design and execution (35%) | Role-aware screens for every required operation; connected workflows (referral pulls the lab result); controls visible (audit, access denied) |
| Distributed architecture (25%) | Network, Sync and Disputes screens; Trust Edge shows agreement state on every shared fact; copies-held table |
| Completeness and deployment readiness (25%) | Demo console, reproducible outage steps, backup/restore and peer enrollment in Admin |
| Problem, impact, innovation (10%) | Referral journey built around a real handoff; measurable timers (time to recovery, queue clearance) |
| Usability and communication (5%) | Plain wording, work queue home, one primary action per screen, English-only clarity |

---

## 13. Demo walkthrough (screens in order)
1. **Normal consensus:** Hospital A doctor creates a referral (4.10), attaches the released lab result, sends. Hospital B admissions sees it, accepts. Network screen shows quorum; entries turn **Final**. An unauthorized user from a limited partner opens the record and gets **Access denied, logged**. Audit shows all three events.
2. **Isolation:** In the demo console, cut Hospital A's external access and stop the lab dependency. Node bar changes; the referral becomes **Pending agreement**; admission, beds and pharmacy keep working; lab orders queue.
3. **Recovery:** Reconnect. Sync screen shows "N sent, 0 duplicates, 1 needs review". Resolve the disputed identity. Audit and agreed records are intact; demo console records recovery time.

---

## 14. Open assumptions to confirm
- Patient identity matching rules (which fields are enough for "same person") are defined by the backend; the UI only presents the decision.
- Quorum size and which peers vote are configurable per deployment; the UI reads them from the local API.
- Whether imaging uses full DICOM viewing or summaries only in the first build (this spec assumes summaries and links).
- Role list and permissions follow the backend RBAC definition; the UI hides or disables, never decides.
- Pilot hospital's actual forms and bed naming conventions need verification with staff before final copy.
