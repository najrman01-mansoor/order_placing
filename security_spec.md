# Security Specification — SHREEJI Client Order Portal

## 1. Data Invariants
1. **Strict Client Isolation**: Every `/orders/{orderId}` and `/auditLogs/{logId}` belongs to an authenticated `clientUid`. A client can never read, list, create, update, or cancel another client's orders or profile PII.
2. **Immutable Client Identity**: Once a client registers their `/clients/{clientUid}` document (`clientId`, `clientName`, `mobileNumber`, `status`), they cannot self-escalate privileges, reactivate a deactivated account, or alter their registered identity without an administrator.
3. **Bounded Multi-Lot Orders**: Orders must contain between `1` and `6` lots (`totalLots == lots.size()`, `1 <= totalLots <= 6`).
4. **Locked Production & Terminal States**: Clients cannot update or request cancellation on orders in `Production Planned`, `Dispatched`, `Delivered`, `Cancelled`, or `Rejected` states.
5. **Immutable Audit Trail**: `/auditLogs/{logId}` documents cannot be updated or deleted by anyone (including clients or admins).
6. **Temporal Integrity**: `createdAt`, `submittedAt`, `updatedAt`, and `timestamp` fields must equal `request.time` on write and cannot be backdated or forged.
7. **Verified Email / Bootstrapped Admin**: Admin privileges require `request.auth.token.email_verified == true` and either the bootstrapped admin email or an explicit `/admins/{uid}` document.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Order Read/Write**: Read `/orders` or write `/orders/SHJ-20261219-9999` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-Client Order Read**: Client B attempts `get(/orders/clientA_order)` or `list(/orders)` without `where('clientUid', '==', clientB.uid)` -> `PERMISSION_DENIED`.
3. **Cross-Client Order Spoofing**: Client B creates `/orders/SHJ-1` with `clientUid: clientA.uid` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Order**: Client A creates `/orders/SHJ-2` including an unallowed ghost field `isConfirmedByAdmin: true` -> `PERMISSION_DENIED`.
5. **7-Lot Overflow Attack**: Client A creates `/orders/SHJ-3` with `totalLots: 7` and 7 elements in `lots` -> `PERMISSION_DENIED`.
6. **Client Self-Confirming Order**: Client A creates `/orders/SHJ-4` with `status: 'Confirmed'` instead of `'Submitted'` -> `PERMISSION_DENIED`.
7. **Modifying Locked Order**: Client A updates `lots` on an order currently in `status: 'Production Planned'` -> `PERMISSION_DENIED`.
8. **Client Self-Reactivation**: Deactivated Client A updates `/clients/{clientA.uid}` to `status: 'active'` -> `PERMISSION_DENIED`.
9. **Spoofed Admin Email (Unverified)**: User with `email: 'najaruddinmansoor785@gmail.com'` and `email_verified: false` attempts to list all `/orders` or write `/products/FDG` -> `PERMISSION_DENIED`.
10. **ID Poisoning (1KB Doc ID)**: Client A creates `/orders/{1024-char-string}` -> `PERMISSION_DENIED`.
11. **Backdated Timestamp Forgery**: Client A creates `/orders/SHJ-5` with `submittedAt` set to a past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering**: Client A attempts `update` or `delete` on `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
