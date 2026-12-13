# Zoomle Fly — Excluded Features (Strict Scope Boundary)

> **Authority**: Revised Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, 10 Dec 2026 — ₹3,80,000).
> **Rule**: None of the features below shall be designed into v1 database tables, API contracts, mobile/web UI routes, or third-party SDK dependencies. Any future request for these items requires a formal commercial Change Request (CR).

---

## 1. Excluded Communication Features
1. **Group Messaging / Group Chats**: Conversations are strictly 1-to-1 (`max_participants = 2`). No group chat creation, group member management, or multi-user chat rooms.
2. **Audio Calling (VoIP / WebRTC)**: No 1:1 or group voice calling, call logs, or VoIP push kits (`CallKit` / `ConnectionService`).
3. **Video Calling (1:1)**: No live peer-to-peer video calls or camera-calling UI.
4. **Group Conferencing**: No multi-party audio/video rooms, screen sharing, or SFU/TURN infrastructure.

---

## 2. Excluded Creator & Local Business Ecosystems
5. **Dedicated Creator Profiles**: All users share a single standard user profile model; no "Creator Mode" toggle, creator verification tiers, or separate creator profile views.
6. **Separate Creator Analytics**: No creator monetization dashboards, RPM/CPM creator earnings charts, or creator audience retention studios (Stitch screens `CR01–CR04` are explicitly discarded).
7. **Creator Subscriptions / Fan Memberships**: Users cannot subscribe monthly to individual creators/channels for paid perks.
8. **Local Business Directory**: No business profile entity, store hours, phone/map directory, or verified business badges.
9. **Local Service Marketplace**: No service listings, service booking calendars, quotes, or provider reviews.
10. **Local Discovery System**: No hyper-local geo-radius business discovery, "near me" merchant feeds, or map-pin business browsing.
11. **Business / Service Management Portals**: No merchant catalog management or local business dashboards.
12. **Business Subscriptions**: No B2B local business listing subscription tiers.

---

## 3. Excluded Monetization, Wallets & Advanced Ad Tech
13. **Internal Transferable Cash Wallet / Withdrawals**: No stored monetary user wallet, peer-to-peer money transfers, bank/UPI/eSewa withdrawal requests, or creator payout ledgers. (Challenge points/XP and Ad-Free Reels minutes are non-monetary).
14. **Advanced Ad Budgeting (Daily / Total Auto-Budgeting)**: Custom Ads do not support automated daily spend caps, pace throttling, or dynamic wallet drawdown.
15. **Automated Campaign Start/End Scheduling**: Custom Ad campaigns follow a manual Admin/Advertiser activation lifecycle rather than automated cron-driven bidding schedules (optional display metadata does not trigger programmatic auctions).
16. **Automated Bidding / RTB / Programmatic Advertising**: No real-time bidding (OpenRTB), second-price auctions, DSP/SSP integrations, or automated CPC/CPM optimization algorithms.
17. **Advanced Ad Optimization / Lookalike ML**: No ML-driven conversion attribution or predictive click-through optimization.
18. **Additional External Ad Networks**: Only **Google AdMob** (mobile) and **Custom Ads** (internal) are integrated — no Meta Audience Network, Unity Ads, AppLovin, or mediation waterfalls.
19. **Google AdSense Website Integration**: Customer Web does **not** load Google AdSense scripts or AdSense ad units (Custom Ads only on Web, or unless separately contracted via CR).

---

## 4. Excluded AI, Learning & Localization Features
20. **AI Image Generation**: **Dalle** is strictly a **Text AI Assistant** despite its name; no text-to-image generation, image editing, or diffusion model endpoints.
21. **Voice-Based AI Assistant**: No speech-to-text voice chat, real-time voice synthesis, or conversational audio AI.
22. **Custom AI Model Training / Fine-Tuning**: Uses hosted LLM APIs with system prompts/safety rules only; no custom weight training, LoRA fine-tuning, or vector RAG training pipelines.
23. **Live Classes / Live Classroom Streaming**: LMS supports pre-recorded video lessons, text lessons, and downloadable files only — no RTMP/WebRTC live classrooms, whiteboards, or live Q&A streams.
24. **Advanced Examination Systems**: No proctoring, webcam monitoring, randomized question banks with adaptive IRT scoring, or formal academic certification proctoring (only Section 14A Quizzes and LMS lesson completion checks).
25. **Automatic UGC Translation**: UI chrome (`en`, `hi`, `ne`) is localized, while user-generated posts, comments, bios, and chat messages remain untranslated in their original language.

---

## 5. Governance Note on Excluded Stitch Artifacts
Stitch mockup screens **`CR01` (Creator Dashboard), `CR02` (Creator Analytics), `CR03` (Creator Tiers), and `CR04` (Creator Payouts)** exist in early design exploration history only. Engineers MUST NOT implement routes, components, APIs, or database tables corresponding to `CR01–CR04`.
