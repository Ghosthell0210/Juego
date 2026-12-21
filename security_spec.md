# Security Specification — EvoRace Bet Firestore Rules

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, listed, created, or updated by the verified owner (`request.auth.uid == userId`), with `email_verified == true`. Clients can only update display metadata (`displayName`, `photoURL`, `updatedAt`) and can NEVER mutate `credits`, `matchesPlayed`, `betsWon`, `netProfit`, or `lastDailyBonusAt`.
2. PII (`email`) is strictly isolated under `/users/{userId}/private/info`, accessible only to `userId`.
3. `LeaderboardEntry` at `/leaderboard/{userId}`, `BetRecord` at `/bets/{betId}`, `MatchRecord` at `/matches/{matchId}`, and `TrackRecord` at `/track_records/{recordId}` are read-only from the Firebase client SDK (`allow create, update, delete: if false`) so clients cannot spoof balances, rankings, match results, or track records (`oval`, `s_curves`, `urban`, `procedural`, `bunker`, `ruins`, `compound`, `nexus`, `arena_proc`). All economy, bets, and history are verified and served by the Node.js server.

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
