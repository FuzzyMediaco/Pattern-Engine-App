# Firestore Security Specification — Pattern Engine

## 1. Data Invariants
1. **Strict Ownership Isolation**: All user profiles, sessions, generated sewing patterns, QA comparisons, and indexed Drive research live under `/users/{userId}` and are readable/writable exclusively by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. **Schema & Size Boundaries**: Every string field enforces `.size() <= maxLength`; arrays (`messages`) are strictly bounded (`<= 40`); every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
3. **Immutable Ownership & Timestamps**: `userId`/`uid` and `createdAt` cannot be modified after creation (`createdAt == request.time` on create; `updatedAt == request.time` on update).
4. **Terminal Session Locking**: Once a `DraftSession` reaches `status == 'archived'`, no further client mutations are allowed.
5. **Relational Integrity on QA Comparisons**: A `QaComparison` document can only be created if the referenced `patternId` actually exists in `/users/{userId}/patterns/{patternId}`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/userA/patterns/pat1`.
2. Unverified email token (`email_verified: false`) writing `/users/userA`.
3. Cross-user read/list/write (`userB` querying `/users/userA/patterns`).
4. Identity spoofing (`userA` creating `/users/userA/patterns/pat1` with `userId: "userB"`).
5. Shadow ghost field injection on create (`isAdmin: true` or `extraField: 1`).
6. Shadow field injection on update (`affectedKeys().hasOnly(...)` rejects unallowlisted fields).
7. Oversized ID poisoning (`patternId` > 128 chars or containing invalid symbols).
8. Oversized string DoW payload (`title` > 160 chars or `visualNotes` > 2000 chars).
9. Forged client timestamp (`createdAt` != `request.time`).
10. Mutating immutable `createdAt` or `userId` during update.
11. Mutating an `'archived'` session document.
12. Orphaned `QaComparison` referencing a non-existent `patternId`.
