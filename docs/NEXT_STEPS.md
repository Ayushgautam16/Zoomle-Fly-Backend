# Zoomle Fly — Next Steps (Phase 2 Review & Phase 3 Entry Checklist)

**Current Gate**: **Phase 2 → Phase 3 Approval Gate**  
**Rule**: Wait for developer approval of Phase 2 before starting Phase 3 (Identity, Auth Completion, Profiles, Privacy & EN/HI/NE Localization).

---

## 1. Phase 2 Review Summary

1. **Docker & Local Infra**: Colima + `docker-compose.yml` running `postgres:16-alpine` (5432), `redis:7-alpine` (6379), `seaweedfs` S3 (9000), and `mailpit` (1025/8025).
2. **Backend Foundation**: All 9 workspace packages/apps build and typecheck cleanly; initial Prisma migration + SQL `CHECK` constraints applied; unit tests (`5/5`) and integration tests (`3/3` covering Health, Refresh Reuse Family Revocation, Cross-Realm Rejection, Admin MFA + CSRF, and Audit Logs) pass; `gitleaks` reports 0 leaks.
3. **Web Foundation**: All 3 Next.js v16 apps (`customer-web`, `super-admin`, `advertiser-dashboard`) typecheck and build cleanly with Stitch Light + Dark tokens and separate realm cookie clients; `gitleaks` reports 0 leaks.
4. **Mobile Foundation**: Expo SDK 58 shell passes `tsc --noEmit`, `npx expo config --type public`, and `gitleaks` (0 leaks). *(Note: local macOS `JDK 17`, full `Xcode`, `CocoaPods`, `Watchman`, and `FFmpeg` remain pending ahead of Phase 5 media & Phase 18 native mobile builds.)*

---

## 2. Phase 3 Entry Scope (Upon Approval)

1. Expand `Zoomle-Fly-Backend` Prisma schema & API for full **Phase 3** Identity & Profile flows:
   - Email/Phone verification OTPs (`otp_verifications` + Mailpit dev adapter), password recovery (`password_resets`), Google/Apple OAuth token verification scaffolding, self-service account deletion request (`deleted_at` + grace window).
   - User Profiles (`GET/PATCH /api/v1/users/me`, `GET /api/v1/users/:handle`), Privacy settings (`is_private`, `show_online_status`), Block & Mute (`POST/DELETE /api/v1/users/:userId/block`, `mute`), and Content/User Abuse Reporting (`POST /api/v1/reports`).
2. Wire **Phase 3 UI** in `Zoomle-Fly-Web` (`customer-web` & `super-admin`) with Light + Dark Stitch parity (`E01–E06`, `P01`, `P02`, `P06`, `ST01`) and full `en`/`hi`/`ne` localization.
3. Add automated integration & cross-account BOLA tests for private profiles and bidirectional blocks.
