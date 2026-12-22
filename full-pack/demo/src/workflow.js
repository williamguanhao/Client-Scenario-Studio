// workflow.js — brief lifecycle: VALIDATED -> PENDING_DESK -> APPROVED -> export. Four-eyes, audited.
// A brief is a validated narrative bound to one engine run (facts hash). Any change to the draft
// or the numbers means a new brief.

import { BlockedError, hashString } from './engine.js';

export const BRIEF_STATUSES = ['DRAFT', 'VALIDATED', 'PENDING_DESK', 'APPROVED'];

export const AUDIT_REQUIRED_FIELDS = ['briefId', 'clientId', 'scenarioId', 'asOf', 'marketDataAsOf', 'engineVersion', 'scenarioHash', 'factsHash', 'draftHash', 'requestedBy', 'approvedBy', 'approvedAt', 'status'];

export function createBrief({ run, draft, validation, now }) {
  if (!run || run.status !== 'OK') throw new BlockedError('INVALID_INPUT', 'A brief requires an OK engine run');
  if (!validation || validation.status !== 'PASS') throw new BlockedError('NARRATIVE_REJECTED', 'Draft failed validation', validation ? validation.reasons : null);
  const draftHash = hashString(draft);
  return {
    briefId: 'BRF-' + hashString(run.meta.factsHash + draftHash).slice(0, 8),
    status: 'VALIDATED',
    clientId: run.client.id,
    clientName: run.client.name,
    scenarioId: run.scenario.id,
    scenarioName: run.scenario.name,
    asOf: run.asOf,
    marketDataAsOf: run.marketDataAsOf,
    engineVersion: run.meta.engineVersion,
    scenarioHash: run.meta.scenarioHash,
    factsHash: run.meta.factsHash,
    draftHash,
    draft,
    totals: run.totals,
    requestedBy: null,
    requestedAt: null,
    approvedBy: null,
    approvedAt: null,
    createdAt: now,
  };
}

export function requestDeskApproval(brief, user, now) {
  if (!brief || brief.status !== 'VALIDATED') throw new BlockedError('INVALID_STATE', `Cannot request approval from status ${brief && brief.status}`);
  if (!user || user.role !== 'rm') throw new BlockedError('ROLE_DENIED', 'Only an RM can request desk approval');
  return { ...brief, status: 'PENDING_DESK', requestedBy: user.id, requestedAt: now };
}

export function approveBrief(brief, user, now) {
  if (!brief || brief.status !== 'PENDING_DESK') throw new BlockedError('INVALID_STATE', `Cannot approve from status ${brief && brief.status}`);
  if (!user || user.role !== 'desk') throw new BlockedError('ROLE_DENIED', 'Only the desk can approve');
  if (user.id === brief.requestedBy) throw new BlockedError('ROLE_DENIED', 'Four-eyes: approver must differ from requester');
  const approved = { ...brief, status: 'APPROVED', approvedBy: user.id, approvedAt: now };
  return { brief: approved, audit: auditRecord(approved) };
}

export function auditRecord(brief) {
  const rec = {};
  for (const k of AUDIT_REQUIRED_FIELDS) {
    if (k === 'briefId') rec[k] = brief.briefId;
    else if (k === 'clientId') rec[k] = brief.clientId;
    else if (k === 'scenarioId') rec[k] = brief.scenarioId;
    else if (k === 'asOf') rec[k] = brief.asOf;
    else if (k === 'marketDataAsOf') rec[k] = brief.marketDataAsOf;
    else if (k === 'engineVersion') rec[k] = brief.engineVersion;
    else if (k === 'scenarioHash') rec[k] = brief.scenarioHash;
    else if (k === 'factsHash') rec[k] = brief.factsHash;
    else if (k === 'draftHash') rec[k] = brief.draftHash;
    else if (k === 'requestedBy') rec[k] = brief.requestedBy;
    else if (k === 'approvedBy') rec[k] = brief.approvedBy;
    else if (k === 'approvedAt') rec[k] = brief.approvedAt;
    else if (k === 'status') rec[k] = brief.status;
  }
  return rec;
}

export function exportBrief(brief) {
  if (!brief || brief.status !== 'APPROVED') throw new BlockedError('NOT_APPROVED', 'Export requires an APPROVED brief');
  return buildExportText(brief);
}

export function buildExportText(brief) {
  return [
    '# Client Scenario Brief (SIMULATED)',
    '',
    '> SIMULATED DATA - SYNTHETIC - NOT FOR CLIENT USE',
    '> Illustrative only. Not investment advice.',
    '',
    `- Client: ${brief.clientName}`,
    `- Scenario: ${brief.scenarioName}`,
    `- Market data as of: ${brief.marketDataAsOf.curve}`,
    `- Engine: v${brief.engineVersion}`,
    `- Brief: ${brief.briefId} | status: ${brief.status}`,
    `- Facts hash: ${brief.factsHash}`,
    `- Draft hash: ${brief.draftHash}`,
    `- Requested by: ${brief.requestedBy} | Approved by: ${brief.approvedBy} at ${brief.approvedAt}`,
    '',
    brief.draft,
    '',
  ].join('\n');
}
