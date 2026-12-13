# Zoomle Fly — Source Document Analysis

## 1. Purpose

This document catalogs and analyzes every source artifact examined during Phase 0 and establishes the authoritative precedence order used to resolve discrepancies across historical agreements, intermediate drafts, UI mockups, and technical specifications.

---

## 2. Inventory of Analyzed Source Documents

| # | Source Document | Location / Origin | Date | Key Figures / Role | Authority Rank |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf` | `/Users/ayush/Downloads/` (26 pages) | 10 Dec 2026 | ₹3,80,000 commercial scope, ~187 requirement points, 80–110 days, 90-day bug support, Play ($25) & Apple ($99 yr-1) fees included, Section 14A Puzzles/Tasks retained, AdMob + SSV added, 4 modules excluded. | **Rank 1 (Governing Commercial Scope)** |
| 2 | Master Development Specification (Sections 5–97) | User-provided spec; summary saved at `docs/reference/MASTER_SPECIFICATION.md` | Dec 2026 | Detailed engineering architecture, 3-repo layout, ~80 DB tables (Section 61), 55+ client confirmations (Section 91), phase-gated workflow, dual Light/Dark Stitch theme directive. | **Rank 2 (Governing Engineering Blueprint)** |
| 3 | `Zoomle_Fly_Feature_Comparison.pdf` | `/Users/ayush/Downloads/` (3 pages) | Pre-10 Dec 2026 | Intermediate comparison showing 190 → 179 points (briefly omitted Puzzles/Tasks before client requested retention in Revised Quotation). | **Rank 3 (Historical Context Only — Superseded)** |
| 4 | `Patkar_Infotech_Package6_Agreement.pdf` | `/Users/ayush/Downloads/` (10 pages) | Earlier baseline | Original ₹5,00,000 Package 6 proposal (190 points, 90–120 days, ₹13k+₹13k separate store publishing fees, included calling/local business/creator monetization/programmatic ads). | **Rank 4 (Historical Baseline — Superseded)** |
| 5 | `PHASE_0_AUDIT.md` & `README.md` | `/Users/ayush/Documents/Zoomlefly/docs/reference/` | 13 Dec 2026 | Local macOS environment audit, GitHub repo state (`Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`, `Zoomle-Fly-Backend`), reference architecture & repo diagrams (`architecture-overview.png`, `repository-structure.png`). | **Rank 2A (Verified Environment Baseline)** |
| 6 | Stitch Project `Zoomle Fly Social App` (`7090709111570468803`) | Stitch MCP (`assets/7e0951fb5e4b4fa39e75e25e09220523` Light, `assets/40e1a9d8dd704512ad43eb1cfca99903` Dark) | Dec 2026 | Visual design system, Light & Dark color tokens, typography (`Inter` + `Noto Sans Devanagari`), screen inventory. Note: Stitch `CR01–CR04` Creator screens are out-of-scope and excluded. | **Rank 2B (Governing UI/Design Tokens, subject to Rank 1 Scope)** |

---

## 3. Critical Observations & Cross-Document Findings

### 3.1 Evolution of Requirement Counts (190 → 179 → ~187)
- **Original Package 6 (190 points, ₹5,00,000)**: Included calling/conferencing, local business directory, dedicated creator ecosystem, and advanced ad bidding/scheduling/programmatic features.
- **Intermediate Comparison Draft (179 points)**: Dropped the 4 excluded modules and initially omitted Puzzles & Tasks.
- **Final Revised Quotation (Approx. 187 points, ₹3,80,000)**: Reinstated **Puzzles, Tasks & Quiz Challenges (Section 14A)** at no extra cost (156 retained points) and added **31 new Google AdMob requirements** (Native Feed 5 & 10, Reels Interstitial ~210s timer, Adaptive Top Banners, Rewarded Ad-Free Reels with SSV, Super Admin AdMob toggles, AdMob Reporting API), totaling **~187 points**.

### 3.2 Store Publishing & Account Ownership Correction
- **Original Agreement**: Listed separate ₹13,000 (Google Play) + ₹13,000 (App Store) testing/publishing fees plus client-paid store registration fees.
- **Revised Quotation**: Explicitly absorbs testing and publishing into the ₹3,80,000 package and includes Developer payment of **$25 (one-time) Google Play Console fee** and **$99 (first-year) Apple Developer Program fee** on **client-owned** developer accounts (`Mr. Lokesh Rawal`). Subsequent annual Apple renewals ($99/yr from Year 2 onward) are client-borne.

### 3.3 Stitch UI Artifact Reconciliation (`CR01–CR04`)
- During initial UI exploration, Stitch generated `CR01–CR04` (Creator Monetization / Payout screens) alongside core social screens.
- Cross-checking against Rank 1 (`Revised Quotation`): Dedicated creator profiles, creator analytics, creator subscriptions, and transferable cash wallets/payouts are **explicitly excluded**.
- **Resolution**: `CR01–CR04` are strictly **excluded from production build** (`EXCLUDED_FEATURES.md`) and replaced by in-scope screens `SUB01` (Subscriptions), `AI01` (Dalle Text AI), `PZ01` (Puzzles/Tasks/Quizzes), `ADM*` (Super Admin), and `ADV*` (Advertiser Dashboard).

### 3.4 Workspace Path & Tooling Reality Check
- Master Spec Section 5 references `~/Documents/Zoomle-Fly`, whereas the active macOS workspace is `/Users/ayush/Documents/Zoomlefly` (without hyphen) containing the three independent Git repositories (`Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`, `Zoomle-Fly-Backend`). All docs treat `/Users/ayush/Documents/Zoomlefly` as the verified local parent path.
- Local tooling audit (`PHASE_0_AUDIT.md`) confirmed `git 2.54.0`, `node v26.10.0`, `npm 11.19.1`, `docker 29.9.1`, `python3 3.9.6` are installed, while `pnpm`, JDK 17, full Xcode, CocoaPods, `watchman`, `ffmpeg`, `eas` CLI, and `gitleaks` must be provisioned prior to Phase 2+ builds.

### 3.5 Precedence Rule for Engineering
Whenever any ambiguity arises during development:
1. **Revised Quotation (10 Dec 2026)** determines *whether* a feature is in scope or excluded.
2. **Master Development Specification & Phase 1 Docs** determine *how* an in-scope feature is architected, secured, and tested.
3. **Pending Client Confirmations (`PENDING_CLIENT_CONFIRMATIONS.md`)** isolate configurable business/merchant parameters using safe sandbox defaults until Mr. Lokesh Rawal provides final production sign-off.
