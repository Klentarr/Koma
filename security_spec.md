# Koma Security Specification

## 1. Data Invariants

1. Every document under `/users/{userId}` and its subcollections (`categories`, `library`, `progress`, `history`) belongs strictly to the authenticated, verified user matching `userId == request.auth.uid`.
2. `ownerId` is immutable and must equal `request.auth.uid` on every create and update.
3. No subcollection record (`categories`, `library`, `progress`, `history`) can be created unless the parent `/users/{userId}` profile document exists.
4. All document IDs (`userId`, `categoryId`, `mangaId`, `chapterKey`, `historyId`) must satisfy `^[a-zA-Z0-9_\-]+$` with maximum length `128`.
5. No shadow/unexpected fields are allowed on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).
6. All server-tracked timestamps (`createdAt`, `updatedAt`, `addedAt`, `readAt`) must equal `request.time` when set or updated.
7. Every string field has strict `.size()` bounds; `genres` array is bounded to `<= 20` items and type-guarded.
8. Enum fields (`theme`, `defaultReaderMode`, `fitMode`, `imageQuality`, `sourceId`) accept only documented values.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Identity Spoofing on Profile**: Create `/users/alice` with `ownerId: "bob"` while signed in as `alice`.
2. **Unverified Email Write**: Create `/users/alice/categories/cat-1` with `email_verified: false`.
3. **Cross-User Read**: Read `/users/bob/library/manga-1` while signed in as `alice`.
4. **Cross-User List**: Query `/users/bob/library` while signed in as `alice`.
5. **Shadow Field Injection on Library**: Create `/users/alice/library/manga-1` with extra field `isAdmin: true`.
6. **Shadow Field on Update**: Update `/users/alice/categories/cat-1` changing `name` plus extra field `hidden: true`.
7. **ID Poisoning**: Create `/users/alice/categories/bad$id/with/chars` or >128-char ID.
8. **Value Poisoning**: Update `/users/alice/library/manga-1` setting `title` to a 5,000-character string.
9. **Invalid Enum Value**: Update `/users/alice` setting `defaultReaderMode: "vr-3d"`.
10. **Forged Timestamp**: Create `/users/alice/history/h-1` with client-supplied `readAt` instead of `request.time`.
11. **Immutable Field Mutation**: Update `/users/alice/library/manga-1` changing `mangaId` or `ownerId`.
12. **Orphaned Subcollection Write**: Create `/users/alice/library/manga-1` when `/users/alice` does not exist yet.
