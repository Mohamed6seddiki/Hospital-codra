import React, { Suspense, lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import { useApp } from './lib/store.jsx'
import { AccessDenied } from './components/ui.jsx'
import { NAV } from './lib/nav.js'
import Login from './pages/Login.jsx'
import Queue from './pages/Queue.jsx'

const PAGES = {
  admission: lazy(() => import('./pages/Admission.jsx')),
  emergency: lazy(() => import('./pages/Emergency.jsx')),
  beds: lazy(() => import('./pages/Beds.jsx')),
  surgery: lazy(() => import('./pages/Surgery.jsx')),
  pharmacy: lazy(() => import('./pages/Pharmacy.jsx')),
  lab: lazy(() => import('./pages/Lab.jsx')),
  radiology: lazy(() => import('./pages/Radiology.jsx')),
  referrals: lazy(() => import('./pages/Referrals.jsx')),
  network: lazy(() => import('./pages/Network.jsx')),
  sync: lazy(() => import('./pages/Sync.jsx')),
  audit: lazy(() => import('./pages/Audit.jsx')),
  admin: lazy(() => import('./pages/Admin.jsx')),
}
const PatientFile = lazy(() => import('./pages/PatientFile.jsx'))
const ReferralDetail = lazy(() => import('./pages/ReferralDetail.jsx'))

function Guard({ perms, children }) {
  const { can } = useApp()
  return perms && !can(...perms) ? <AccessDenied /> : children
}

export default function App() {
  const { user, starting } = useApp()
  if (starting) return <p className="p-6">Loading…</p>
  if (!user) return <Login />
  return (
    <Suspense fallback={<p className="p-6">Loading…</p>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Queue />} />
          {NAV.filter((n) => PAGES[n.key]).map((n) => {
            const Page = PAGES[n.key]
            return <Route key={n.key} path={n.key} element={<Guard perms={n.perms}><Page /></Guard>} />
          })}
          <Route path="patients/:id" element={<Guard perms={['patient_demographics:read']}><PatientFile /></Guard>} />
          <Route path="referrals/:id" element={<Guard perms={['referral_packet:read']}><ReferralDetail /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
