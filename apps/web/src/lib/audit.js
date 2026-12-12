import { iso, uid, hashStr } from './util.js'

const body = (prev, r) =>
  [prev, r.seq, r.at, r.who, r.role, r.action, r.target, r.reason, r.outcome].join('|')

export function addAudit(d, user, a) {
  const prev = d.audit.length ? d.audit[d.audit.length - 1].hash : 'GENESIS'
  const rec = {
    id: uid('A'), seq: d.audit.length + 1, at: iso(),
    who: user?.name || 'system', role: user?.roleLabel || 'system',
    action: a.action, target: a.target || '', hospital: d.siteId,
    reason: a.reason || '', outcome: a.outcome || 'allowed', prev,
  }
  rec.hash = hashStr(body(prev, rec))
  d.audit.push(rec)
  return rec
}

export function verifyAudit(list) {
  let prev = 'GENESIS'
  for (const r of list) {
    if (r.prev !== prev || r.hash !== hashStr(body(prev, r))) return { ok: false, badAt: r.seq }
    prev = r.hash
  }
  return { ok: true, count: list.length }
}
