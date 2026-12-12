import React, { useState } from 'react'
import { useHospital } from '../lib/store.jsx'
import { Button, Callout, Card, Field, PageHeader, Textarea, patientOf } from '../components/ui.jsx'

export default function Maternity() {
  const { s, a } = useHospital()
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(null)
  return (
    <>
      <PageHeader title="Maternity" sub="Delivery and the handoff to the neonatal team. Kept minimal in this build." />
      <div className="space-y-4">
        {s.maternity.map((m) => (
          <Card key={m.id}>
            <h2 className="text-lg font-bold">{patientOf(s, m.patientId)?.name}, bed {m.bed}</h2>
            <p className="text-slate-soft">Stage: {m.stage}</p>
            {m.handoff ? (
              <div className="mt-3"><Callout tone="ok">Handed to the neonatal team by {m.handoff.by}: {m.handoff.note}</Callout></div>
            ) : open === m.id ? (
              <div className="mt-3 space-y-3 max-w-lg">
                <Field label="Handoff note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex gap-2"><Button disabled={!note} onClick={() => { a.neonatalHandoff(m.id, note); setOpen(null); setNote('') }}>Hand to neonatal team</Button><Button variant="text" onClick={() => setOpen(null)}>Cancel</Button></div>
              </div>
            ) : (
              <Button className="mt-3" variant="secondary" onClick={() => setOpen(m.id)}>Record handoff to neonatal team</Button>
            )}
          </Card>
        ))}
      </div>
    </>
  )
}
