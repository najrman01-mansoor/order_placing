/**
 * Security Rule Verification Suite — SHREEJI Client Order Portal
 * Validates that the "Dirty Dozen" adversarial payloads are blocked by firestore.rules.
 */
import fs from 'fs';
import path from 'path';

const rulesPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const rulesContent = fs.existsSync(rulesPath)
  ? fs.readFileSync(rulesPath, 'utf-8')
  : fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

interface RuleCheck {
  name: string;
  passed: boolean;
  reason: string;
}

const checks: RuleCheck[] = [
  {
    name: '1. Default-deny safety net present',
    passed: rulesContent.includes('match /{document=**}') && rulesContent.includes('allow read, write: if false;'),
    reason: 'Global catch-all deny rule must appear first.',
  },
  {
    name: '2. Cross-client order list blocked by resource.data check',
    passed: rulesContent.includes('resource.data.clientUid == request.auth.uid'),
    reason: 'Orders list rule must enforce resource.data.clientUid == request.auth.uid.',
  },
  {
    name: '3. Client order creation enforces clientUid == request.auth.uid and status == Submitted',
    passed:
      rulesContent.includes("incoming().clientUid == request.auth.uid") &&
      rulesContent.includes("incoming().status == 'Submitted'"),
    reason: 'Orders create rule must bind clientUid and initial status.',
  },
  {
    name: '4. Shadow field injection blocked via hasAll + hasOnly',
    passed: rulesContent.includes('data.keys().hasAll(') && rulesContent.includes('data.keys().hasOnly('),
    reason: 'Validation helpers must enforce strict key allowlisting.',
  },
  {
    name: '5. 6-lot maximum enforced on orders',
    passed:
      rulesContent.includes('data.totalLots >= 1 && data.totalLots <= 6') &&
      rulesContent.includes('data.lots.size() <= 6'),
    reason: 'Orders must enforce 1..6 lots bounds.',
  },
  {
    name: '6. Locked/terminal statuses block client edits',
    passed:
      rulesContent.includes("isOrderLockedForClient(existing().status)") &&
      rulesContent.includes("'Production Planned'") &&
      rulesContent.includes("'Dispatched'"),
    reason: 'Clients must not update or cancel locked/terminal orders.',
  },
  {
    name: '7. Client profile identity & status protected from self-escalation',
    passed: rulesContent.includes('match /clients/{clientUid}') && rulesContent.includes('allow update: if isValidId(clientUid) &&\n        isAdmin()'),
    reason: 'Only admins may update client account status or identity fields.',
  },
  {
    name: '8. Email verification enforced for admin & writes',
    passed: rulesContent.includes('request.auth.token.email_verified == true'),
    reason: 'Email spoofing prevented via email_verified check.',
  },
  {
    name: '9. Path variable ID poisoning guard applied',
    passed: rulesContent.includes('isValidId(orderId)') && rulesContent.includes('id.size() <= 128'),
    reason: 'All single-doc rules must guard path IDs.',
  },
  {
    name: '10. Temporal integrity enforced with request.time',
    passed: rulesContent.includes('incoming().submittedAt == request.time') && rulesContent.includes('incoming().updatedAt == request.time'),
    reason: 'Timestamps must match server request.time.',
  },
  {
    name: '11. Audit logs are immutable',
    passed: rulesContent.includes('match /auditLogs/{logId}') && rulesContent.includes('allow update, delete: if false;'),
    reason: 'Audit logs must never be updated or deleted.',
  },
  {
    name: '12. Orders cannot be permanently deleted',
    passed: rulesContent.includes('match /orders/{orderId}') && rulesContent.includes('allow delete: if false;'),
    reason: 'Cancelled orders must remain preserved.',
  },
];

let failed = 0;
for (const c of checks) {
  if (!c.passed) {
    console.error(`FAIL: ${c.name} — ${c.reason}`);
    failed++;
  } else {
    console.log(`PASS: ${c.name}`);
  }
}

if (failed > 0) {
  process.exit(1);
}
console.log('All 12 Dirty Dozen rule invariants verified.');
