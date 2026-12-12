import React, { useState } from 'react'
import { ShieldCheck, ShieldAlert } from 'lucide-react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Field, Input, PageHeader, Select } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'
import { verifyAudit } from '../lib/audit.js'

export default function Audit() {
  const { s, auditCheck } = useHospital()
  const [q, setQ] = useState('')
  const [act, setAct] = useState('')
  const [out, setOut] = useState('')
  const [tamper, setTamper] = useState(null)
  const check = auditCheck()
  const actions = [...new Set(s.audit.map((r) => r.action.split('.')[0]))].sort()
  const rows = [...s.audit].reverse().filter((r) =>
    (!q || [r.who, r.target, r.action, r.reason].join(' ').toLowerCase().includes(q.toLowerCase())) &&
    (!act || r.action.startsWith(act)) && (!out || r.outcome === out))
  const runTamper = () => {
    const copy = structuredClone(s.audit)
    const i = Math.max(0, copy.length - 3)
    copy[i].target = copy[i].target + ' (edited)'
    setTamper(verifyAudit(copy))
  }
  return (
    <>
      <PageHeader title="Audit" sub="Who did what, to which record, and when. Entries cannot be edited or removed." />
      <div className="mb-4">
        {check.ok
          ? <Callout tone="ok"><span className="flex items-center gap-2"><ShieldCheck size={18} aria-hidden="true" /> Audit log verified: no gaps, {check.count} entries. Checked just now.</span></Callout>
          : <Callout tone="alarm"><span className="flex items-center gap-2"><ShieldAlert size={18} aria-hidden="true" /> Audit log changed at entry {check.badAt}. Treat as a security incident.</span></Callout>}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={runTamper}>Test: simulate tampering on a copy</Button>
          {tamper && <span className="font-medium">{tamper.ok ? 'Tampering was not detected.' : `Tampering detected at entry ${tamper.badAt}. The real log was not touched.`}</span>}
        </div>
      </div>
      <Card className="mb-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Search"><Input value={q} onChange={(e) => setQ(e.target.value)} /></Field>
          <Field label="Action type"><Select value={act} onChange={(e) => setAct(e.target.value)}><option value="">All</option>{actions.map((x) => <option key={x}>{x}</option>)}</Select></Field>
          <Field label="Outcome"><Select value={out} onChange={(e) => setOut(e.target.value)}><option value="">All</option><option value="allowed">Allowed</option><option value="denied">Denied</option><option value="break-glass">Break-glass</option></Select></Field>
        </div>
      </Card>
      <div className="bg-paper rounded-card border border-mist overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Outcome</th><th>Reason</th><th>Chain</th></tr></thead>
          <tbody>
            {rows.slice(0, 200).map((r) => (
              <tr key={r.id} className={r.outcome === 'denied' ? '!bg-[#FBE9E7]' : ''}>
                <td className="font-mono text-sm">{r.seq}</td><td>{fmtDateTime(r.at)}</td>
                <td>{r.who}<div className="text-sm text-slate-soft">{r.role}</div></td>
                <td className="font-mono text-sm">{r.action}</td><td>{r.target}</td>
                <td className={r.outcome === 'denied' ? 'font-bold text-alarm' : ''}>{r.outcome === 'denied' ? 'Denied' : r.outcome === 'break-glass' ? 'Break-glass' : 'Allowed'}</td>
                <td>{r.reason}</td><td className="font-mono text-xs">{r.hash.slice(0, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
