# GradeWise Firestore Security Specification

## 1. Data Invariants
1. Every `/users/{userId}` document is private PII owned exclusively by the verified Google account whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. Listing `/users` is globally denied (`allow list: if false;`) to prevent scraping student emails or hall ticket numbers.
3. `uid`, `authProvider`, and `createdAt` on `/users/{userId}` are immutable after creation; `updatedAt` and `createdAt` must equal `request.time`.
4. Every `/users/{userId}/semesters/{semesterId}` document requires its parent `/users/{userId}` document to exist (Master Gate), must have `ownerUid == request.auth.uid == userId`, and `semesterId` matching the document ID.
5. All string fields enforce explicit `.size()` bounds; all IDs match `^[a-zA-Z0-9_\-]+$`; `subjects` and `draftEntries` lists are capped at `<= 20` items and check element type when non-empty.
6. `allow list` on `/users/{userId}/semesters` explicitly enforces `resource.data.ownerUid == request.auth.uid`.

## 2. "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated read** of `/users/alice`.
2. **Unverified email write** (`email_verified: false`) creating `/users/alice`.
3. **Cross-user PII read** (`bob` reading `/users/alice`).
4. **Users collection scrape** (`list` on `/users`).
5. **Identity spoofing** (`alice` creating `/users/alice` with `uid: "bob"`).
6. **Shadow field injection** (`isAdmin: true` in `/users/alice` create payload).
7. **Timestamp forgery** (`createdAt` set to a client past timestamp instead of `request.time`).
8. **Immutable field mutation** (`alice` updating `uid` or `createdAt` on `/users/alice`).
9. **Resource poisoning ID** (`semesterId` containing invalid characters or >128 bytes).
10. **Unbounded array DoS** (`subjects` list with 25 entries on `/users/alice/semesters/s1`).
11. **Value poisoning** (`presentSemester: 99` or `section: "ABC"` on `/users/alice`).
12. **Orphaned subcollection write** (`alice` creating `/users/alice/semesters/s1` before parent `/users/alice` exists).
