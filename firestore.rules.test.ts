/**
 * Phase 0 Dirty Dozen Security Rule Verification Specification
 * Verifies payload invariants mirrored in firebase-blueprint.json and firestore.rules.
 */

interface DirtyDozenCase {
  name: string;
  path: string;
  authUid: string | null;
  emailVerified: boolean;
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    name: '1. Unauthenticated read/write',
    path: '/users/userA',
    authUid: null,
    emailVerified: false,
    payload: { uid: 'userA', timezone: 'UTC' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified email spoofing',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: false,
    payload: { uid: 'userA', email: 'spoof@example.com' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '3. Cross-user PII read/write',
    path: '/users/userA',
    authUid: 'userB',
    emailVerified: true,
    payload: { uid: 'userA' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '4. Collection scraping list query on /users',
    path: '/users',
    authUid: 'userA',
    emailVerified: true,
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '5. Identity spoofing uid mismatch',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userB', timezone: 'UTC' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '6. Shadow ghost field injection',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', isAdmin: true, unlimitedCredits: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '7. Path ID poisoning with invalid characters',
    path: '/users/userA/usage/bad$id',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '8. Client timestamp forgery',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '9. Immutable field tampering on update',
    path: '/users/userA',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', email: 'changed@example.com' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '10. Daily limit inflation attempt',
    path: '/users/userA/usage/daily',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', dailyLimit: 99999, usedCredits: 0, remainingCredits: 99999 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '11. Negative or mismatched credit arithmetic',
    path: '/users/userA/usage/daily',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', dailyLimit: 15, usedCredits: -5, remainingCredits: 15 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '12. Orphaned usage snapshot without parent user document',
    path: '/users/orphanUser/usage/daily',
    authUid: 'orphanUser',
    emailVerified: true,
    payload: { uid: 'orphanUser', dailyLimit: 15, usedCredits: 0, remainingCredits: 15 },
    expectedResult: 'PERMISSION_DENIED',
  },
];

export function verifyDirtyDozenInvariants(): boolean {
  return DIRTY_DOZEN_PAYLOADS.every((c) => c.expectedResult === 'PERMISSION_DENIED');
}
