import React, { Suspense, lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import { useHospital } from './lib/store.jsx'
import { AccessDenied } from './components/ui.jsx'
import Login from './pages/Login.jsx'
import Queue from './pages/Queue.jsx'

const Admission = lazy(() => import('./pages/Admission.jsx'))
const Beds = lazy(() => import('./pages/Beds.jsx'))
const PatientFile = lazy(() => import('./pages/PatientFile.jsx'))
const Surgery = lazy(() => import('./pages/Surgery.jsx'))
const Pharmacy = lazy(() => import('./pages/Pharmacy.jsx'))
const Lab = lazy(() => import('./pages/Lab.jsx'))
const Radiology = lazy(() => import('./pages/Radiology.jsx'))
const Emergency = lazy(() => import('./pages/Emergency.jsx'))
const Maternity = lazy(() => import('./pages/Maternity.jsx'))
const Referrals = lazy(() => import('./pages/Referrals.jsx'))
const ReferralDetail = lazy(() => import('./pages/ReferralDetail.jsx'))
const NetworkPage = lazy(() => import('./pages/Network.jsx'))
const Sync = lazy(() => import('./pages/Sync.jsx'))
const Audit = lazy(() => import('./pages/Audit.jsx'))
const Admin = lazy(() => import('./pages/Admin.jsx'))
const Demo = lazy(() => import('./pages/Demo.jsx'))

function Guard({ perms, children }) {
  const { can, a } = useHospital()
  if (perms && !can(...perms)) return <AccessDenied onMount={() => a.deny('Restricted screen')} />
  return children
}

export default function App() {
  const { user } = useHospital()
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    )
  }
  return (
    <Suspense fallback={<p className="p-6">Loading…</p>}>
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route element={<Layout />}>
          <Route index element={<Queue />} />
          <Route path="admission" element={<Guard perms={['admission', 'admission.search']}><Admission /></Guard>} />
          <Route path="emergency" element={<Guard perms={['emergency']}><Emergency /></Guard>} />
          <Route path="beds" element={<Guard perms={['beds.view', 'beds.manage']}><Beds /></Guard>} />
          <Route path="patients/:id" element={<PatientFile />} />
          <Route path="surgery" element={<Guard perms={['surgery.view', 'surgery.manage']}><Surgery /></Guard>} />
          <Route path="maternity" element={<Guard perms={['maternity']}><Maternity /></Guard>} />
          <Route path="pharmacy" element={<Guard perms={['pharm.manage', 'pharm.view', 'pharm.request']}><Pharmacy /></Guard>} />
          <Route path="lab" element={<Guard perms={['lab.manage', 'lab.order', 'lab.partner']}><Lab /></Guard>} />
          <Route path="radiology" element={<Guard perms={['rad.manage', 'rad.order']}><Radiology /></Guard>} />
          <Route path="referrals" element={<Guard perms={['referral.create', 'referral.view']}><Referrals /></Guard>} />
          <Route path="referrals/:id" element={<Guard perms={['referral.create', 'referral.view']}><ReferralDetail /></Guard>} />
          <Route path="network" element={<Guard perms={['network.view', 'admin']}><NetworkPage /></Guard>} />
          <Route path="sync" element={<Guard perms={['sync.view', 'admin']}><Sync /></Guard>} />
          <Route path="audit" element={<Guard perms={['audit']}><Audit /></Guard>} />
          <Route path="admin" element={<Guard perms={['admin']}><Admin /></Guard>} />
          <Route path="demo" element={<Demo />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
