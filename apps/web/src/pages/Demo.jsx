import React, { useEffect, useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, PageHeader, StateChip } from '../components/ui.jsx'
import { dur, fmtTime } from '../lib/util.js'

function Toggle({ on, label, onLabel, offLabel, onChange, hint }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-mist">
      <div><p className="font-bold">{label}</p><p className="text-sm text-slate-soft">{hint}</p></div>
      <div className="flex items-center gap-3">
        <span className="font-medium">{on ? onLabel : offLabel}</span>
        <Button variant={on ? 'secondary' : 'danger'} onClick={() => onChange(!on)}>{on ? 'Restore' : 'Stop'}</Button>
      </div>
    </div>
  )
}

export default function Demo() {
  const { s, a, agree, queued } = useHospital()
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t) }, [])
  const sinceFail = s.outage.startedAt ? Date.now() - new Date(s.outage.startedAt).getTime() : null
  const pending = s.entries.filter((e) => e.state === 'pending').length + s.referrals.filter((r) => r.state === 'pending').length
  const held = s.entries.filter((e) => e.state === 'held').length
  const down = s.net.labDown
  const report = [
    `Failure simulated: ${s.net.internetCut ? 'external access cut' : 'external access ok'}; stopped instances: ${Object.entries(s.net.peersUp).filter(([, v]) => !v).map(([k]) => k).join(', ') || 'none'}; lab dependency ${down ? 'interrupted' : 'running'}.`,
    `Isolation lasted: ${s.outage.lastDurationMs != null ? dur(s.outage.lastDurationMs) : 'not yet recovered or not run'}.`,
    `Reconciliation took: ${s.sync.lastMs != null ? dur(s.sync.lastMs) : 'n/a'}.`,
    `Changes sent after reconnection: ${s.sync.summary?.sent ?? 0}. Duplicates created: ${s.sync.summary?.dupCreated ?? 0}. Repeated deliveries ignored: ${s.sync.summary?.dupBlocked ?? 0}.`,
    `Still needing review: ${s.disputes.filter((d) => !d.resolved).length} dispute(s), ${held} held change(s).`,
    `Audit log: ${s.audit.length} entries.`,
  ].join('\n')

  return (
    <>
      <PageHeader title="Demo console" sub="Reproduce the outage and recovery drill with synthetic data. Each control acts on this instance only." />
      <div className="grid xl:grid-cols-2 gap-5">
        <Card>
          <h2 className="font-bold text-lg">Controls</h2>
          <Toggle on={s.net.internetCut} label="External access" hint="Cuts this hospital off from all peers and outside services." onLabel="Cut" offLabel="Connected" onChange={(v) => a.setInternetCut(v)} />
          {['B', 'C', 'D'].map((id) => (
            <Toggle key={id} on={!s.net.peersUp[id]} label={`Hospital ${id} instance`} hint="Stops that hospital's instance." onLabel="Stopped" offLabel="Running" onChange={(v) => a.setPeer(id, !v)} />
          ))}
          <Toggle on={down} label="Laboratory service" hint="Interrupts a department dependency inside this hospital." onLabel="Not responding" offLabel="Running" onChange={(v) => a.setLabDown(v)} />
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => { if (confirm('Reset all demo data?')) a.resetDemo() }}>Reset demo data</Button>
          </div>
        </Card>

        <Card>
          <h2 className="font-bold text-lg mb-3">Live timers</h2>
          <dl className="grid grid-cols-2 gap-y-3">
            <dt className="text-slate-soft">Agreement possible</dt><dd className="font-bold">{agree ? 'Yes' : 'No, working locally'}</dd>
            <dt className="text-slate-soft">Time since failure</dt><dd className="font-bold">{sinceFail != null ? dur(sinceFail) : 'No failure now'}</dd>
            <dt className="text-slate-soft">Last isolation lasted</dt><dd className="font-bold">{s.outage.lastDurationMs != null ? dur(s.outage.lastDurationMs) : 'n/a'}</dd>
            <dt className="text-slate-soft">Reconciled in</dt><dd className="font-bold">{s.sync.lastMs != null ? dur(s.sync.lastMs) : 'n/a'}</dd>
            <dt className="text-slate-soft">Queued changes</dt><dd className="font-bold">{queued}</dd>
            <dt className="text-slate-soft">Duplicates created</dt><dd className="font-bold">{s.sync.summary?.dupCreated ?? 0}</dd>
            <dt className="text-slate-soft">Repeated deliveries ignored</dt><dd className="font-bold">{s.sync.summary?.dupBlocked ?? 0}</dd>
          </dl>
        </Card>

        <Card>
          <h2 className="font-bold text-lg mb-3">What remains available right now</h2>
          <ul className="space-y-2">
            {[['Admission and patient file', true], ['Beds', true], ['Pharmacy dispensing on local stock', true], ['Surgery schedule and handover', true], ['Radiology', true], ['Laboratory orders', true], ['Laboratory result release', !down], ['Referral sending', agree], ['Final agreement on shared entries', agree]].map(([l, ok]) => (
              <li key={l} className="flex items-center justify-between gap-3"><span>{l}</span><StateChip state={ok ? 'final' : (l.startsWith('Laboratory result') ? 'held' : 'pending')} detail={ok ? 'Working' : l.startsWith('Laboratory result') ? 'Held: lab not responding' : 'Queued until peers agree'} /></li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="font-bold text-lg mb-3">What is held</h2>
          <p>Waiting for peers: <strong>{pending}</strong>. Held for confirmation: <strong>{held}</strong>. Queued in the outbox: <strong>{queued}</strong>.</p>
          <p className="text-sm text-slate-soft mt-1">Held items name who can resolve them. Open Sync for the list.</p>
        </Card>

        <Card className="xl:col-span-2">
          <h2 className="font-bold text-lg mb-2">Drill steps</h2>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Sign in as Dr. Leila R., open Laboratory, verify and release the creatinine result.</li>
            <li>Sign in as Dr. Amine B., open Referrals, open the draft, attach the result and send it to Hospital B. Watch it turn Final.</li>
            <li>Sign in as Hakim Z. (limited partner) and open the full patient file. It is denied and logged.</li>
            <li>Here: cut external access and stop the laboratory service. Create a lab order and a note. See Pending agreement.</li>
            <li>Restore both. Watch the sync summary, then resolve the identity dispute in Sync.</li>
            <li>Sign in as Rachid A. (code 123456) and open Audit to verify the log.</li>
          </ol>
          <h3 className="font-bold mt-4 mb-1">Drill report</h3>
          <pre className="bg-mist rounded-field p-3 text-sm whitespace-pre-wrap">{report}</pre>
          <Button className="mt-2" variant="secondary" onClick={() => { navigator.clipboard?.writeText(report); a.toast('Report copied') }}>Copy drill report</Button>
        </Card>
      </div>
    </>
  )
}
