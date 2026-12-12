import React, { useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Dialog, PageHeader, StateChip, Card, Select, patientOf } from '../components/ui.jsx'
import { initials, ago, fmtTime } from '../lib/util.js'
import { peerFresh } from '../lib/store.jsx'

const STATUS = { free: 'Free', occupied: 'Occupied', cleaning: 'Cleaning', reserved: 'Reserved' }
const TILE = { free: 'border-sea bg-paper', occupied: 'border-slate bg-[#EAF0F0]', cleaning: 'border-hold bg-[#FBF1DD]', reserved: 'border-stale bg-paper border-dashed' }

export default function Beds() {
  const { s, a, can } = useHospital()
  const manage = can('beds.manage')
  const [moving, setMoving] = useState(null)
  const [to, setTo] = useState('')
  const [dis, setDis] = useState(null)
  const [chk, setChk] = useState({ summary: false, rx: false, follow: false })
  const wards = [...new Set(s.beds.map((b) => b.ward))]
  const free = s.beds.filter((b) => b.status === 'free')
  return (
    <>
      <PageHeader title="Beds" sub="Live for this hospital. Other hospitals' counts show when they were last verified." />
      <div className="space-y-6">
        {wards.map((w) => (
          <section key={w} aria-labelledby={`w-${w}`}>
            <h2 id={`w-${w}`} className="text-lg font-bold mb-2">{w} <span className="text-slate-soft font-normal text-base">{s.beds.filter((b) => b.ward === w && b.status === 'free').length} free</span></h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {s.beds.filter((b) => b.ward === w).map((b) => {
                const p = b.patientId && patientOf(s, b.patientId)
                return (
                  <div key={b.id} className={`border-2 rounded-card p-3 ${TILE[b.status]}`}>
                    <div className="flex justify-between items-baseline"><span className="font-bold font-mono">{b.id}</span><span className="text-sm">{STATUS[b.status]}</span></div>
                    <div className="mt-1 min-h-[22px]">{p ? `${initials(p.name)}` : ''}</div>
                    <div className="text-sm text-slate-soft">{b.since ? `${ago(b.since)} in bed` : ''}</div>
                    {manage && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {b.status === 'occupied' && b.patientId && <>
                          <Button variant="text" className="!min-h-[36px]" onClick={() => { setMoving(b); setTo('') }}>Move</Button>
                          <Button variant="text" className="!min-h-[36px]" onClick={() => { setDis(b); setChk({ summary: false, rx: false, follow: false }) }}>Discharge</Button>
                        </>}
                        {b.status === 'cleaning' && <Button variant="text" className="!min-h-[36px]" onClick={() => a.setBedStatus(b.id, 'free')}>Mark clean</Button>}
                        {b.status === 'reserved' && <Button variant="text" className="!min-h-[36px]" onClick={() => a.setBedStatus(b.id, 'free')}>Release</Button>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        ))}

        <section>
          <h2 className="text-lg font-bold mb-2">Beds at other hospitals, for transfers</h2>
          <Card className="overflow-x-auto !p-0">
            <table className="tbl">
              <thead><tr><th>Hospital</th><th>Ward</th><th>Free beds</th><th>Reliability</th></tr></thead>
              <tbody>
                {s.peerBeds.map((b, i) => {
                  const fresh = peerFresh(s, b.hospital)
                  return (
                    <tr key={i}>
                      <td>Hospital {b.hospital}</td><td>{b.ward}</td><td className="font-bold">{b.free}</td>
                      <td><StateChip state={fresh ? 'final' : 'stale'} detail={fresh ? `Verified ${fmtTime(b.verifiedAt)}` : `Last verified ${fmtTime(b.verifiedAt)}`} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
          <p className="text-sm text-slate-soft mt-2">Do not promise a bed at another hospital from a stale count. Confirm with the receiving admissions desk.</p>
        </section>
      </div>

      <Dialog open={!!moving} onClose={() => setMoving(null)} title={`Move patient from ${moving?.id}`}>
        <label className="block font-bold mb-1" htmlFor="mv">Move to bed</label>
        <Select id="mv" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose a free bed</option>
          {free.map((b) => <option key={b.id} value={b.id}>{b.id}, {b.ward}</option>)}
        </Select>
        <div className="flex gap-2 mt-4">
          <Button disabled={!to} onClick={() => { a.moveBed(moving.id, to); setMoving(null); a.toast('Patient moved') }}>Move patient</Button>
          <Button variant="text" onClick={() => setMoving(null)}>Cancel</Button>
        </div>
      </Dialog>

      <Dialog open={!!dis} onClose={() => setDis(null)} title="Discharge checklist">
        <div className="space-y-3">
          {[['summary', 'Discharge summary written'], ['rx', 'Prescriptions released'], ['follow', 'Follow-up booked']].map(([k, l]) => (
            <label key={k} className="flex items-center gap-3 min-h-[44px]">
              <input type="checkbox" className="w-5 h-5 accent-[#0B5A63]" checked={chk[k]} onChange={(e) => setChk({ ...chk, [k]: e.target.checked })} />{l}
            </label>
          ))}
        </div>
        <div className="flex gap-2 mt-4">
          <Button disabled={!Object.values(chk).every(Boolean)} onClick={() => { a.discharge(dis.id, dis.patientId); setDis(null) }}>Discharge patient</Button>
          <Button variant="text" onClick={() => setDis(null)}>Cancel</Button>
        </div>
      </Dialog>
    </>
  )
}
