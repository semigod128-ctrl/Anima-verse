/**
 * Phase 0 Security Rules Test Specification for AnimeVerse Firestore Rules.
 * Verifies that all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface RulesTestCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: RulesTestCase[] = [
  {
    id: 1,
    name: 'Shadow field injection on /users/{userId}',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/users/attacker1',
    payload: {
      uid: 'attacker1',
      username: 'attacker1',
      usernameLower: 'attacker1',
      avatarUrl: '',
      bannerUrl: '',
      bio: '',
      status: 'active',
      trackedCount: 0,
      followersCount: 0,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-admin escalation on /admins/{uid}',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/admins/attacker1',
    payload: { uid: 'attacker1', grantedBy: 'attacker1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read on /users/{other}/private/info',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'get',
    path: '/users/victim1/private/info',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified admin email spoofing',
    actor: { uid: 'spoof1', email: 'semigod128@gmail.com', email_verified: false },
    operation: 'create',
    path: '/customCatalog/90000001',
    payload: { mediaId: 90000001, title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-user watchlist write spoofing',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/users/victim1/listEntries/154587',
    payload: { userId: 'victim1', mediaId: 154587, status: 'completed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized body resource poisoning on review',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/reviews/rev_oversized',
    payload: {
      userId: 'attacker1',
      summary: 'Oversized',
      body: 'x'.repeat(5000),
      rating: 10,
      status: 'published',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-forged createdAt timestamp on activity',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/activities/act_forged_time',
    payload: {
      userId: 'attacker1',
      kind: 'post',
      body: 'Forged timestamp',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable userId mutation on list entry update',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'update',
    path: '/users/attacker1/listEntries/154587',
    payload: { userId: 'victim1', status: 'completed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Non-admin hiding another user review',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'update',
    path: '/reviews/victim_review_1',
    payload: { status: 'hidden' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-admin modifying resolved moderation report',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'update',
    path: '/reports/report_resolved_1',
    payload: { status: 'open' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unauthorized read of another user notification',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'get',
    path: '/notifications/victim_notif_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array overflow and type poisoning in list entry genres',
    actor: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    operation: 'create',
    path: '/users/attacker1/listEntries/999',
    payload: {
      userId: 'attacker1',
      mediaId: 999,
      genres: [123, 456],
      status: 'watching',
    },
    expected: 'PERMISSION_DENIED',
  },
];
