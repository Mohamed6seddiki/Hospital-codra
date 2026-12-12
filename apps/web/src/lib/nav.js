/** Work areas and the server permissions that open them ("resource:action"). */
import {
  ListChecks, UserPlus, BedDouble, Scissors, Pill, FlaskConical, ScanLine, Siren, Share2,
  Network, RefreshCw, ScrollText, Settings,
} from 'lucide-react'

export const NAV = [
  { key: '', label: 'Work queue', icon: ListChecks, perms: null },
  { key: 'admission', label: 'Admission', icon: UserPlus, perms: ['patient_demographics:propose', 'admission_encounter_bed:propose'] },
  { key: 'emergency', label: 'Emergency', icon: Siren, perms: ['patient_demographics:propose', 'clinical_record:propose'] },
  { key: 'beds', label: 'Beds', icon: BedDouble, perms: ['admission_encounter_bed:read'] },
  { key: 'lab', label: 'Laboratory', icon: FlaskConical, perms: ['lab_order:read'] },
  { key: 'pharmacy', label: 'Pharmacy', icon: Pill, perms: ['medication_request:read'] },
  { key: 'radiology', label: 'Radiology', icon: ScanLine, perms: ['radiology_surgery_report:read'] },
  { key: 'surgery', label: 'Surgery', icon: Scissors, perms: ['radiology_surgery_report:read'] },
  { key: 'referrals', label: 'Referrals', icon: Share2, perms: ['referral_packet:read'] },
  { key: 'network', label: 'Network', icon: Network, perms: null },
  { key: 'sync', label: 'Sync', icon: RefreshCw, perms: ['sync_coordination:read', 'identity_links:read'] },
  { key: 'audit', label: 'Audit', icon: ScrollText, perms: ['local_audit_break_glass:read'] },
  { key: 'admin', label: 'Admin', icon: Settings, perms: ['local_audit_break_glass:toggle'] },
]
