import { iso, uid } from './util.js'
import { addAudit } from './audit.js'

// Config/reference data (LAB_STEPS, PHARM_STEPS, RAD_STEPS, TEST_CATALOG, EXAM_CATALOG)
// is now fetched from the backend API via the store's `config` state.
// See: api.js (getCatalogs, getWards, getTriage, getServices, getOrg, getPairing)

const hist = (body, by, minsAgo, reason = 'Created') => [{ version: 1, body, by, at: iso(-minsAgo), reason }]

function entry(o) {
  return {
    id: uid('E'), version: 1, origin: 'A', state: 'final', detail: 'Agreed by 4 of 4 hospitals',
    verifiedAt: iso(), history: hist(o.body, o.author, o.min), at: iso(-o.min), authorRole: o.authorRole || 'Doctor',
    ...o,
  }
}

export function makeSeed() {
  const d = {
    version: 1,
    siteId: 'A',
    hospitals: [
      { id: 'A', name: 'Hospital A', city: 'Algiers', kind: 'hospital' },
      { id: 'B', name: 'Hospital B', city: 'Blida', kind: 'hospital' },
      { id: 'C', name: 'Hospital C', city: 'Setif', kind: 'hospital' },
      { id: 'D', name: 'Hospital D', city: 'Oran', kind: 'hospital' },
    ],
    partners: [
      { id: 'K1', name: 'Clinic K1', kind: 'Clinic', access: 'Referrals and summaries only' },
      { id: 'L1', name: 'Independent lab L1', kind: 'Laboratory', access: 'Lab orders and results only' },
      { id: 'P1', name: 'Pharmacy P1', kind: 'Pharmacy', access: 'Prescriptions and dispensing only' },
    ],
    quorum: 3,
    net: { internetCut: false, peersUp: { B: true, C: true, D: true }, labDown: false },
    outage: { startedAt: null, lastDurationMs: null, recoveredAt: null },
    patients: [
      { id: '1024', name: 'Yasmine Haddad', dob: '1971-06-14', sex: 'Female', phone: '0555 01 10 24', emergencyContact: 'Samir Haddad (spouse)', allergies: ['Penicillin'], identity: 'Verified at 2 hospitals', home: 'A' },
      { id: '1031', name: 'Karim Ouali', dob: '1984-03-02', sex: 'Male', phone: '0555 01 10 31', emergencyContact: 'Amel Ouali (sister)', allergies: [], identity: 'Identity under review', home: 'A' },
      { id: '1040', name: 'Lina Mebarki', dob: '2001-11-22', sex: 'Female', phone: '0555 01 10 40', emergencyContact: 'Rabah Mebarki (father)', allergies: [], identity: 'Verified at 1 hospital', home: 'A' },
      { id: '1052', name: 'Walid Cherif', dob: '1958-01-09', sex: 'Male', phone: '0555 01 10 52', emergencyContact: 'Hanane Cherif (spouse)', allergies: ['Latex'], identity: 'Verified at 3 hospitals', home: 'A' },
      { id: '1060', name: 'Nesrine Aouf', dob: '1993-07-30', sex: 'Female', phone: '0555 01 10 60', emergencyContact: 'Idir Aouf (brother)', allergies: [], identity: 'Verified at 2 hospitals', home: 'C' },
    ],
    peerRecords: [{ id: 'B-7731', name: 'Karim Ouali', dob: '1984-03-20', origin: 'B' }],
    entries: [],
    referrals: [],
    beds: [],
    peerBeds: [],
    rooms: [
      { id: 'OR1', status: 'ready', reason: '' },
      { id: 'OR2', status: 'cleaning', reason: '' },
      { id: 'OR3', status: 'blocked', reason: 'Equipment check due' },
    ],
    cases: [
      { id: 'S-11', patientId: '1052', procedure: 'Inguinal hernia repair', room: 'OR1', start: '10:00', end: '11:30', ready: { consent: true, labs: false, blood: true, instruments: true, anesthesia: true }, handover: null },
      { id: 'S-12', patientId: '1040', procedure: 'Caesarean section', room: 'OR2', start: '13:00', end: '14:15', ready: { consent: true, labs: true, blood: false, instruments: false, anesthesia: true }, handover: null },
    ],
    labOrders: [
      { id: 'L-201', patientId: '1024', test: 'Creatinine', priority: 'Urgent', step: 4, result: '0.9 mg/dL (normal)', orderedBy: 'Dr. Amine B.', at: iso(-40), sentToLab: true, rejected: null },
      { id: 'L-202', patientId: '1031', test: 'Complete blood count', priority: 'Routine', step: 1, result: '', orderedBy: 'Dr. Amine B.', at: iso(-30), sentToLab: true, rejected: null },
      { id: 'L-203', patientId: '1052', test: 'Blood glucose', priority: 'Routine', step: 2, result: '', orderedBy: 'Dr. Amine B.', at: iso(-20), sentToLab: true, rejected: null },
    ],
    pharmReqs: [
      { id: 'P-101', patientId: '1024', item: 'Aspirin 300 mg tablets', qty: 2, requestedBy: 'Dr. Amine B.', step: 0, at: iso(-28) },
      { id: 'P-102', patientId: '1052', item: 'Cefazolin 1 g injection', qty: 1, requestedBy: 'Dr. Amine B.', step: 1, at: iso(-50) },
    ],
    stock: [
      { id: 'S1', item: 'Aspirin 300 mg tablets', batch: 'AS-2207', expiry: '2027-02-28', qty: 120, min: 100, loc: 'Shelf A2' },
      { id: 'S2', item: 'Aspirin 300 mg tablets', batch: 'AS-2309', expiry: '2027-09-30', qty: 400, min: 100, loc: 'Shelf A2' },
      { id: 'S3', item: 'Cefazolin 1 g injection', batch: 'CF-2211', expiry: '2027-01-31', qty: 36, min: 40, loc: 'Fridge 1' },
      { id: 'S4', item: 'Cefazolin 1 g injection', batch: 'CF-2402', expiry: '2027-11-30', qty: 80, min: 40, loc: 'Fridge 1' },
      { id: 'S5', item: 'Paracetamol 500 mg tablets', batch: 'PA-2301', expiry: '2027-06-30', qty: 900, min: 300, loc: 'Shelf B1' },
    ],
    movements: [
      { id: uid('M'), at: iso(-300), item: 'Paracetamol 500 mg tablets', batch: 'PA-2301', delta: -20, by: 'Karim M.', ref: 'P-088' },
    ],
    peerStock: [
      { hospital: 'B', item: 'Aspirin 300 mg tablets', qty: 260, verifiedAt: iso(-5) },
      { hospital: 'C', item: 'Aspirin 300 mg tablets', qty: 90, verifiedAt: iso(-5) },
      { hospital: 'B', item: 'Cefazolin 1 g injection', qty: 12, verifiedAt: iso(-5) },
    ],
    radReqs: [
      { id: 'R-31', patientId: '1024', exam: 'Chest X-ray', step: 0, when: '', report: '', requestedBy: 'Dr. Amine B.', at: iso(-35) },
      { id: 'R-32', patientId: '1052', exam: 'Abdominal ultrasound', step: 1, when: 'Today 15:30', report: '', requestedBy: 'Dr. Amine B.', at: iso(-90) },
    ],
    emergency: [
      { id: 'E-501', patientId: '1024', complaint: 'Chest pain, shortness of breath', triage: 2, service: 'Cardiology', arrived: iso(-80), status: 'Under examination' },
    ],
    maternity: [
      { id: 'M-1', patientId: '1040', stage: 'Pre-operative', bed: 'N1', handoff: null },
    ],
    outbox: [],
    processed: [],
    sync: { running: false, progress: null, summary: null, lastMs: null },
    disputes: [
      {
        id: 'D-1', patientId: '1031', kind: 'Identity', resolved: false, choice: null,
        a: { origin: 'Hospital A', author: 'Nadia H.', at: iso(-600), value: 'Karim Ouali, born 1984-03-02' },
        b: { origin: 'Hospital B', author: 'Admissions B', at: iso(-420), value: 'Karim Ouali, born 1984-03-20' },
      },
    ],
    audit: [],
    lastBackupAt: null,
  }

  const A = 'Hospital A'
  d.entries = [
    entry({ patientId: '1024', type: 'note', title: 'Chest pain, shortness of breath', body: 'Arrived by ambulance. Pain started two hours ago, radiating to the left arm. Suspected cardiac cause. ECG requested.', author: 'Dr. Amine B.', version: 3, min: 70, history: [
      { version: 1, body: 'Arrived by ambulance. Chest pain.', by: 'Dr. Amine B.', at: iso(-78), reason: 'Created' },
      { version: 2, body: 'Arrived by ambulance. Chest pain radiating to the left arm.', by: 'Dr. Amine B.', at: iso(-74), reason: 'Added detail' },
      { version: 3, body: 'Arrived by ambulance. Pain started two hours ago, radiating to the left arm. Suspected cardiac cause. ECG requested.', by: 'Dr. Amine B.', at: iso(-70), reason: 'Added onset time and ECG request' },
    ] }),
    entry({ patientId: '1024', type: 'vitals', title: 'Vital signs', body: 'Blood pressure 150/95, heart rate 104, oxygen saturation 94%, temperature 37.2 C.', author: 'Samira K.', authorRole: 'Nurse', min: 55 }),
    entry({ patientId: '1024', type: 'lab', title: 'Troponin I: 0.9 ng/mL (high)', body: 'Released by the laboratory. Above the reference range.', author: 'Dr. Leila R.', authorRole: 'Lab verifier', min: 25, releasedResult: true }),
    entry({ patientId: '1024', type: 'local', title: 'Social work note', body: 'Family contacts arranged. This note stays in Hospital A.', author: 'Nadia H.', authorRole: 'Admissions clerk', min: 20, state: 'local', detail: 'Stays in this hospital' }),
    entry({ patientId: '1024', type: 'allergy', title: 'Penicillin allergy', body: 'Rash and swelling reported in 2019. Recorded at Hospital B.', author: 'Dr. Nour F.', authorRole: 'Doctor', origin: 'B', min: 3000 }),
    entry({ patientId: '1031', type: 'identity', title: 'Identity link to a Hospital B record', body: 'A Hospital B record (B-7731) has a similar name. Link after verification.', author: 'Nadia H.', authorRole: 'Admissions clerk', min: 600, state: 'disputed', detail: 'Two versions: review' }),
    entry({ patientId: '1031', type: 'note', title: 'Admitted to Medicine, bed M3', body: 'Abdominal pain for two days. Blood count requested.', author: 'Dr. Amine B.', min: 200 }),
    entry({ patientId: '1052', type: 'note', title: 'Pre-operative assessment', body: 'Right inguinal hernia. Fit for surgery. Latex allergy: latex-free gloves required.', author: 'Dr. Amine B.', min: 180 }),
    entry({ patientId: '1040', type: 'note', title: 'Maternity admission', body: 'Planned caesarean section today. Baby will go to the neonatal team after birth.', author: 'Dr. Sara L.', min: 240 }),
    entry({ patientId: '1060', type: 'lab', title: 'Creatinine: 1.1 mg/dL (normal)', body: 'Released by the Hospital C laboratory before the referral.', author: 'Dr. Hind M.', authorRole: 'Lab verifier', origin: 'C', min: 90, releasedResult: true }),
    entry({ patientId: '1060', type: 'note', title: 'Referral summary from Hospital C', body: 'Needs cardiology review and a bed at Hospital A. Stable for transport.', author: 'Dr. Hind M.', origin: 'C', min: 95 }),
  ]
  const labC = d.entries.find((e) => e.patientId === '1060' && e.type === 'lab')

  d.referrals = [
    {
      id: 'R-2026-014', patientId: '1024', direction: 'out', from: 'A', to: 'B', urgency: 'Urgent',
      reason: 'Suspected cardiac condition, needs cardiology bed', summary: 'Chest pain and shortness of breath. Troponin high. Penicillin allergy.',
      attachedEntryId: null, shared: false, accepted: false, transfer: false, handedOver: false, declined: null, infoRequested: false,
      state: 'local', detail: 'Draft. Not shared yet.', createdAt: iso(-15), createdBy: 'Dr. Amine B.', history: [{ at: iso(-15), text: 'Draft created by Dr. Amine B.' }],
    },
    {
      id: 'R-2026-009', patientId: '1060', direction: 'in', from: 'C', to: 'A', urgency: 'Urgent',
      reason: 'Cardiology review and inpatient bed', summary: 'Stable for transport. Creatinine normal.',
      attachedEntryId: labC.id, shared: true, accepted: false, transfer: false, handedOver: false, declined: null, infoRequested: false,
      state: 'final', detail: 'Agreed by 4 of 4 hospitals', createdAt: iso(-95), createdBy: 'Dr. Hind M.', history: [{ at: iso(-95), text: 'Sent by Hospital C' }],
    },
  ]

  const wards = [
    ['Medicine', 'M', 8], ['Surgery', 'S', 6], ['Cardiology', 'C', 6], ['Maternity', 'N', 4],
  ]
  wards.forEach(([ward, p, n]) => {
    for (let i = 1; i <= n; i++) d.beds.push({ id: `${p}${i}`, ward, label: `${p}${i}`, status: 'free', patientId: null, since: null })
  })
  const setBed = (id, status, patientId = null, minsAgo = 0) => {
    const b = d.beds.find((x) => x.id === id)
    b.status = status; b.patientId = patientId; b.since = patientId ? iso(-minsAgo) : null
  }
  setBed('M3', 'occupied', '1031', 200)
  setBed('S2', 'occupied', '1052', 150)
  setBed('N1', 'occupied', '1040', 240)
  setBed('M5', 'cleaning')
  setBed('C2', 'reserved')
  setBed('M1', 'occupied', null)
  d.beds.find((b) => b.id === 'M1').status = 'cleaning'

  d.peerBeds = [
    { hospital: 'B', ward: 'Cardiology', free: 2, verifiedAt: iso(-4) },
    { hospital: 'B', ward: 'Medicine', free: 5, verifiedAt: iso(-4) },
    { hospital: 'C', ward: 'Cardiology', free: 1, verifiedAt: iso(-4) },
    { hospital: 'D', ward: 'Cardiology', free: 3, verifiedAt: iso(-4) },
  ]

  // Seed audit trail
  const sys = { name: 'system', roleLabel: 'system' }
  const nadia = { name: 'Nadia H.', roleLabel: 'Admissions clerk' }
  const amine = { name: 'Dr. Amine B.', roleLabel: 'Doctor' }
  addAudit(d, sys, { action: 'node.start', target: `${A} instance started` })
  addAudit(d, nadia, { action: 'patient.open', target: 'Patient 1031' })
  addAudit(d, amine, { action: 'patient.open', target: 'Patient 1024' })
  addAudit(d, amine, { action: 'entry.create', target: 'Patient 1024: Chest pain, shortness of breath' })
  addAudit(d, sys, { action: 'consensus.commit', target: 'entries/Patient 1024 note v3' })
  return d
}
