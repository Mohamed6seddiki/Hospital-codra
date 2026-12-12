export const USERS = [
  { id: 'u-doc', name: 'Dr. Amine B.', role: 'doctor', roleLabel: 'Doctor', unit: 'care' },
  { id: 'u-nurse', name: 'Samira K.', role: 'nurse', roleLabel: 'Nurse', unit: 'care' },
  { id: 'u-adm', name: 'Nadia H.', role: 'admissions', roleLabel: 'Admissions clerk', unit: 'admission' },
  { id: 'u-pharm', name: 'Karim M.', role: 'pharmacist', roleLabel: 'Pharmacist', unit: 'pharmacy' },
  { id: 'u-lab', name: 'Yacine T.', role: 'lab', roleLabel: 'Lab technician', unit: 'lab', canVerify: false },
  { id: 'u-labv', name: 'Dr. Leila R.', role: 'lab', roleLabel: 'Lab verifier', unit: 'lab', canVerify: true },
  { id: 'u-rad', name: 'Omar S.', role: 'radiology', roleLabel: 'Radiology technician', unit: 'radiology' },
  { id: 'u-surg', name: 'Sofia D.', role: 'surgery', roleLabel: 'Surgery coordinator', unit: 'surgery' },
  { id: 'u-admin', name: 'Rachid A.', role: 'admin', roleLabel: 'Hospital admin', unit: 'admin' },
  { id: 'u-partner', name: 'Hakim Z.', role: 'partner', roleLabel: 'Limited partner (Lab L1)', unit: 'partner' },
]

export const PERMS = {
  doctor: ['patient.read', 'patient.write', 'referral.create', 'referral.respond', 'referral.view', 'lab.order', 'rad.order', 'pharm.request', 'beds.view', 'surgery.view', 'emergency', 'network.view', 'sync.view', 'admission.search'],
  nurse: ['patient.read', 'patient.vitals', 'beds.view', 'pharm.view', 'emergency', 'maternity', 'admission.search'],
  admissions: ['patient.read', 'admission', 'admission.search', 'beds.manage', 'beds.view', 'referral.respond', 'referral.view', 'emergency', 'maternity', 'network.view'],
  pharmacist: ['pharm.manage'],
  lab: ['lab.manage'],
  radiology: ['rad.manage'],
  surgery: ['surgery.manage', 'surgery.view', 'beds.view'],
  admin: ['admin', 'audit', 'network.view', 'sync.view', 'beds.view'],
  partner: ['lab.partner'],
}
export const can = (user, ...perms) => !!user && perms.some((p) => PERMS[user.role]?.includes(p))
