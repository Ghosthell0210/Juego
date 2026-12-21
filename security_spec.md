# Security Specification — EvoRace Bet Firestore Rules

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, listed, created, or updated by the verified owner (`request.auth.uid == userId`), with `email_verified == true`.
2. PII (`email`) is strictly isolated under `/users/{userId}/private/info`, accessible only to `userId`.
3. `LeaderboardEntry` at `/leaderboard/{userId}` contains zero PII, requires `isPublic == true`, and can only be written by `userId`.
4. `BetRecord` at `/bets/{betId}` belongs strictly to `userId == request.auth.uid`, is immutable after creation (`allow update, delete: if false`), and rejects negative amounts, invalid `gameMode`, or invalid statuses.
5. `MatchRecord` at `/matches/{matchId}` requires `reporterUid == request.auth.uid`, `isPublic == true`, valid `gameMode` (`race` or `arena`) and `trackKey`, and is immutable once created.
6. `TrackRecord` at `/track_records/{recordId}` requires `reporterUid == request.auth.uid`, `isPublic == true`, valid `trackKey` (`oval`, `s_curves`, `urban`, `procedural`, `bunker`, `ruins`, `compound`, `arena_proc`), and updates can only improve (decrease) `bestTimeMs`.

## 2. Adversarial Payloads Tested ("Dirty Dozen")
1. Unauthenticated read on `/users/{uid}` -> `PERMISSION_DENIED`
2. Cross-user read on `/users/{otherUid}` -> `PERMISSION_DENIED`
3. Unverified email write on `/users/{uid}` (`email_verified: false`) -> `PERMISSION_DENIED`
4. Shadow field injection (`isAdmin: true`) on `/users/{uid}` -> `PERMISSION_DENIED`
5. Giant 10KB `displayName` string on `/leaderboard/{uid}` -> `PERMISSION_DENIED`
6. Forged `uid` mismatch (`data.uid != request.auth.uid`) on `/users/{uid}` -> `PERMISSION_DENIED`
7. Modifying immutable `createdAt` on `/users/{uid}` update -> `PERMISSION_DENIED`
8. Cross-user bet spoofing (`userId != request.auth.uid`) on `/bets/{betId}` -> `PERMISSION_DENIED`
9. Mutating a settled `/bets/{betId}` document -> `PERMISSION_DENIED`
10. Listing `/bets` without `where('userId', '==', uid)` -> `PERMISSION_DENIED`
11. Injecting oversized document ID (`> 128 chars`) or invalid chars (`../`) -> `PERMISSION_DENIED`
12. Fake `TrackRecord` update increasing `bestTimeMs` -> `PERMISSION_DENIED`
