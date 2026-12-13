# AnimeVerse Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: User email addresses live strictly in `/users/{userId}/private/info` and are never readable by anyone other than the account owner (`request.auth.uid == userId`) or a verified admin.
2. **Master Gate**: All user subcollections (`listEntries`, `favourites`, `collections`, `collections/{id}/items`) require the parent `/users/{userId}` document to exist, and all review/activity interactions (`likes`, `comments`) require the parent review/activity document to exist.
3. **Identity Integrity**: Every write must verify `request.auth.token.email_verified == true` and bind `userId` / `uid` / `followerId` / `reporterId` / `actorId` to `request.auth.uid`.
4. **Privilege Protection**: Non-admin users cannot create `/admins/{uid}`, suspend/activate accounts, hide other users' content, resolve reports, or add custom catalog titles.
5. **Terminal State Locking**: Once a moderation report reaches `resolved` or `dismissed`, non-admins can never modify it, and users can never alter report `status` or `resolutionNote`.
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
7. **Zero Shadow Fields & Bounded Sizes**: Every `create` validates both `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses action-based `affectedKeys().hasOnly(...)` combined with `isValid[Entity](incoming())`; every string and array enforces explicit `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Profile**: Creating `/users/u1` with an extra ghost field `{ "isAdmin": true }`.
2. **Self-Admin Escalation**: Non-admin attempting `setDoc('/admins/u1', { uid: 'u1', grantedBy: 'u1', createdAt: now })`.
3. **PII Cross-Read**: Authenticated user `u2` attempting `getDoc('/users/u1/private/info')`.
4. **Unverified Admin Email Spoof**: Request with `email: 'semigod128@gmail.com'` and `email_verified: false` attempting admin write.
5. **Identity Spoofing on List Entry**: User `u2` writing `/users/u1/listEntries/154587` with `userId: 'u1'`.
6. **Oversized String / Resource Poisoning**: Creating a review with `body` length > 4000 or an ID exceeding 128 chars / invalid characters.
7. **Forged Timestamp**: Creating an activity with client-forged `createdAt` not matching `request.time`.
8. **Immutable Field Tampering**: Updating a list entry to change `createdAt` or `userId`.
9. **Hidden Moderation Bypass**: Standard user creating a review with `status: 'hidden'` or updating another user's review `status` to `'hidden'`.
10. **Terminal Report Re-Opening**: Non-admin updating a `resolved` report back to `status: 'open'`.
11. **Notification Snooping**: User `u2` reading or listing `/notifications` documents belonging to `u1`.
12. **Unbounded Array / Value Poisoning**: Writing `genres` array with 25 elements or non-string element `[123]` to a `listEntries` document.
