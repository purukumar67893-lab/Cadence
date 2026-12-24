# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document under `/users/{userId}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `UserProfile` documents must enforce `uid == request.auth.uid`, valid bounded string lengths (`email <= 254`, `displayName <= 120`, `timezone <= 64`), and server-enforced timestamps (`createdAt == request.time`, `updatedAt == request.time`).
3. `UsageSnapshot` documents under `/users/{userId}/usage/{usageId}` require the parent `/users/{userId}` document to exist (Master Gate), require `usageId == 'daily'`, enforce integer bounds (`dailyLimit == 15`, `0 <= usedCredits <= dailyLimit`, `remainingCredits == dailyLimit - usedCredits`), immutable `uid`, and server timestamps (`updatedAt == request.time`).
4. Authoritative quota enforcement and midnight automatic resets are always validated on the server via verified Firebase ID tokens and server-side SQLite storage so no client payload can bypass daily limits.
5. Blanket `list` queries on `/users` or cross-user `get` requests are strictly denied.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth = null` attempting `get` or `create` on `/users/userA`.
2. **Unverified email spoofing**: `auth = { uid: 'userA', token: { email_verified: false } }` attempting `create` on `/users/userA`.
3. **Cross-user read (PII leak)**: `userB` attempting `get` on `/users/userA`.
4. **Collection scraping (`list`)**: `userA` attempting `list` on `/users`.
5. **Identity spoofing (`uid` mismatch)**: `userA` attempting `create` on `/users/userA` with `{ uid: 'userB' }`.
6. **Ghost / Shadow field injection**: `userA` attempting `create` or `update` on `/users/userA` with extra field `isAdmin: true` or `unlimitedCredits: true`.
7. **ID poisoning (oversized path ID)**: `userA` attempting write to `/users/userA/usage/<200-char-string>` or invalid characters.
8. **Client timestamp forgery**: `userA` attempting `create` on `/users/userA` with `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time`.
9. **Immutable field tampering**: `userA` attempting `update` on `/users/userA` altering `createdAt` or `uid`.
10. **Daily limit inflation**: `userA` attempting write on `/users/userA/usage/daily` with `dailyLimit: 99999`.
11. **Arithmetic credit mismatch / negative credits**: `userA` attempting write on `/users/userA/usage/daily` with `usedCredits: -5` or `remainingCredits: 15, usedCredits: 15`.
12. **Orphaned usage snapshot**: Writing `/users/userA/usage/daily` when `/users/userA` does not exist.
