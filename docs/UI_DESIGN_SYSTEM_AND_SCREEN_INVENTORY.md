# UI Design System & Complete Screen Inventory — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Stitch Project**: `Zoomle Fly Social App` (`projects/7090709111570468803`)  
**Scope Alignment**: Revised ₹3,80,000 Quotation (10 Dec 2026) — Mandatory Dual-Theme Parity (Light + Dark) across Mobile (`Zoomle-Fly-Mobile`) and Web (`Zoomle-Fly-Web`: Customer Web, Super Admin, Advertiser Dashboard)

---

## 1. Dual-Theme Design System Architecture

Every screen across Web and Mobile MUST implement **both Light and Dark themes from day one** via shared semantic design tokens (`packages/ui` in `Zoomle-Fly-Web` and `src/theme` / NativeWind config in `Zoomle-Fly-Mobile`), paired with user theme preference (`System` | `Light` | `Dark`).

### Brand & Editorial Philosophy
- **Visual Direction**: Clean editorial minimalism with utilitarian structure; content (regional photography, community video, Devanagari & English discussions) takes center stage.
- **Hard Visual Restraints (Both Themes)**:
  1. **NO gradient backgrounds** on buttons, cards, or headers.
  2. **NO glassmorphism / backdrop blur effects** on sheets, navbars, or overlays.
  3. **NO heavy drop shadows** — hierarchy relies strictly on flat tonal layering and `1px` hairline dividers.
  4. **NO emoji-based navigation icons** — use restrained `22px–24px` outline Lucide icons (filled/active accent when selected) paired with visible text labels.
  5. **NO fake verified badges** next to user or channel names.
  6. **NO rounded corners on media containers** — photos, videos, reels thumbnails, and event banners use **`0px` corner radius**.

---

## 2. Canonical Color Tokens (Light vs Dark)

Extracted directly from Stitch Design Systems:
- **Light Design System**: `assets/7e0951fb5e4b4fa39e75e25e09220523` (`Zoomle Fly`)
- **Dark Design System**: `assets/40e1a9d8dd704512ad43eb1cfca99903` (`Zoomle Fly Dark`)

| Semantic Token | Light Value (`Zoomle Fly`) | Dark Value (`Zoomle Fly Dark`) | Usage |
|---|---|---|---|
| `bg.canvas` | `#F6F8FB` (Stitch `background` `#F7F9FC`) | `#0F1419` (`canvas` / `surface_dim`) | Outer desktop gutters, app background canvas |
| `bg.surface` | `#FFFFFF` (`surface_container_lowest`) | `#161D26` (`surface`) | Primary feed rows, cards, inputs, drawers |
| `bg.surfaceSubtle` | `#F2F4F7` (`surface_container_low`) | `#171C21` (`surface_container_low`) | Incoming chat bubbles, subtle grouped sections |
| `bg.elevated` | `#FFFFFF` (`surface_container_lowest`) | `#1E2733` (`elevated-container`) | Bottom sheets, modals, popovers, dropdowns |
| `bg.selected` | `#EAF1FF` (Light accent tint / `primary_fixed` `#DBE1FF`) | `#172554` (`selected-surface`) | Selected chips, active nav/list highlight, unread rows |
| `accent.primary` | `#1756D1` (`primary_container`; M3 `primary` `#003FA7`) | `#3B82F6` (`customColor`; M3 `primary` `#ADC6FF` / `primary_container` `#4D8EFF`) | Primary CTAs, active tabs, focus rings, active icons |
| `accent.onPrimary` | `#FFFFFF` (`on_primary`) | `#F7F9FC` (primary CTA text on `#3B82F6`) | Label text inside primary buttons |
| `text.primary` | `#111827` (`on_surface` `#191C1E`) | `#F7F9FC` (`text-primary`; `on_surface` `#DEE3EA`) | Headlines, post captions, primary labels |
| `text.secondary` | `#526175` (`secondary` `#516073` / `on_surface_variant` `#434654`) | `#94A3B8` (`text-secondary`; `on_surface_variant` `#C2C6D6`) | Timestamps, handles, counts, helper copy |
| `border.hairline` | `#E3E8EF` (`outline_variant` `#C3C6D6`) | `#273244` (`divider`; `outline_variant` `#424754`) | `1px` row dividers, input outlines, modal borders |
| `status.success` | `#10B981` | `#10B981` (`success`) | Quiz pass, payment success, active subscription |
| `status.danger` | `#BA1A1A` (`error`) | `#EF4444` (`danger`; `error` `#FFB4AB`) | Validation errors, destructive actions, lockout warnings |
| `status.warning` | `#A83B00` (`tertiary_container`) | `#DF7412` (`tertiary_container`) | Pending moderation, expiry countdowns |

---

## 3. Typography, Devanagari Fallback & Layout Scale

### 3.1 Font Stack
- **Primary**: `Inter` (`400`, `500`, `600`, `700`)
- **Devanagari Fallback (Mandatory for Hindi `hi` & Nepali `ne`)**: `Noto Sans Devanagari` (`400`, `500`, `600`, `700`)
- **Web Stack**: `'Inter', 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif`
- **Mobile (`expo-font`)**: Preload `Inter-{Regular,Medium,SemiBold,Bold}` + `NotoSansDevanagari-{Regular,Medium,SemiBold,Bold}` on splash (`E01`).

### 3.2 Type Scale Tokens (Identical Across Light & Dark)
| Token | Font Size | Line Height | Weight | Letter Spacing | Usage |
|---|---|---|---|---|---|
| `title-lg` | `24px` | `30px` | `700` | `-0.015em` | Screen titles, onboarding headlines |
| `heading-md` | `18px` | `24px` | `600` | `-0.01em` | Section headers, modal sheet titles |
| `heading-sm` | `16px` | `24px` | `600` | `0` | Author names, video/course titles |
| `body-md` | `16px` | `24px` | `400` | `0` | Post captions, chat bubbles, article paragraphs |
| `body-sm` | `14px` | `20px` | `400` | `0` | Secondary descriptions, comment text |
| `label-lg` | `16px` | `24px` | `500` | `0` | Prominent list row labels |
| `label-md` | `14px` | `20px` | `500` | `0` | Button labels, chip text, tab labels |
| `label-sm` | `12px` | `16px` | `500` | `0` | Badges, `Sponsored` / `Ad` tags |
| `metadata-sm` | `12px` | `16px` | `400` | `0` | Timestamps, view counts, remaining AI quota |

### 3.3 Spacing, Grid, Radius & Component Tokens
- **Base Unit**: `4px` (`space-xs: 4px`, `space-sm: 8px`, `space-md: 12px`, `space-lg / gutter / margin: 16px`, `space-xl: 24px`).
- **Desktop / Tablet Reading Column**: `max-width: 640px` centered over `#F6F8FB` (Light) / `#0F1419` (Dark) at `≥ 768px` and `≥ 1024px`.
- **Minimum Touch Target**: `48px × 48px` on ALL buttons, icon triggers, checkboxes (`20px` visual inside `48px` hitbox), tabs, and list rows.
- **Border Radii**:
  - **Media (Photos, Videos, Reels thumbs, Event/Course banners)**: `0px` (strictly rectangular).
  - **Buttons, Inputs, Chips**: `12px` (Stitch Light spec) / `8px` (`ROUND_EIGHT` Stitch Dark spec — standardize via semantic token `--radius-control: 10px` or theme-matched `12px` Light / `8px` Dark; prefer unified `10px` or per-theme token so visual parity is exact).
  - **Bottom Sheets / Modals**: `16px` top corners (`16px 16px 0 0` on mobile sheets), `1px` hairline top/outer border.
- **Elevation**: Zero heavy shadows; flat tonal separation + `1px` horizontal hairlines (`#E3E8EF` Light / `#273244` Dark).

---

## 4. Complete Existing Stitch Screen Inventory (`7090709111570468803`)

### 4.1 Brand & Media Assets (3)
| Screen / Asset ID | Title | Dimensions | Usage |
|---|---|---|---|
| `962cdb6f4742438789fff07d06f85263` | `Zoomle Fly Wordmark` | `220×64` | Header / Splash wordmark |
| `17658229857969835263` | `Logo-black-transparent.png` | `2048×1366` | Brand asset (also in `docs/reference/`) |
| `8adb73fcc40549699efea7b784dfa9bd` | Phewa Lake Pokhara sample photo | `896×1200` | Editorial sample photography |
| `06fd870e95714fd88dd17ead995a4169` | Jabalpur lane sample photo | `768×1376` | Editorial sample vertical photography |

*(Note: Total 71 Stitch entries = 4 asset entries above + 67 UI screens below.)*

### 4.2 Core Navigation & Dual-Theme Matched Screens (16 Screens = 8 Light + 8 Dark)
| Code | Screen Title | Light Screen ID | Dark Screen ID | Target Module |
|---|---|---|---|---|
| `M01` | Home | `dcce292c1b5c47a5b03de6b7e42393e6` | `3455177850af4fe995bf8a916783a28a` | `SOCIAL_FEED_ARCHITECTURE.md` |
| `M02` | Reels | `30cc46433341459e83f79677c097c623` | `6cca84b425fa415188d2827ff68d1efe` | `REELS_ARCHITECTURE.md` |
| `M03` | Create | `4455e8bef8d74c85b9e7a369b7e96678` | `fa8d3f4701e147ddbf767613b0cb656e` | `POST_AND_THREAD_WORKFLOW.md` |
| `M04` | Communities | `cd8cd74b22f24301b51b86fa0b1502a9` | `34cdefdaab5a4c07b9b835e12bccb55b` | `COMMUNITY_ARCHITECTURE.md` |
| `M05` | Profile | `574e425cd919484e8537b8381b6bf1158` | `7c8469b7e55d499c86377ddafc165ccb` | `USER_PRIVACY_WORKFLOW.md` |
| `W01` | Desktop Home | `43aa8fbef0c84c55bd3c19122f8d514b` | `09dbb4313caa4b51b1d603f36823cf56` | `SOCIAL_FEED_ARCHITECTURE.md` |
| `AF01` | Ad-Free Reels Overview & Opt-In | `83b0ac83415947f1a18a520b2d2cc81e` | `3585192d6f734027a5cc40da950dcb4a` | `REELS_ARCHITECTURE.md` / AdMob SSV |
| `AF02` | Pass & Support Plans | `af8294d2f1154797af5f590a65d91a85` | `f9ad8b4fccb2473ba433d56aadb41bc8` | Subscriptions / Ad-Free |
| `AF03` | Ad-Free Reels Player State | `4307a19acfa0449eb64c78bf4025f90d` | `dbd215ec0a3440858ff5406bef627afe` | `REELS_ARCHITECTURE.md` |
| `AF04` | Ad-Free Settings & Impact | `e7ed7019d8f24511be7daa6b0d92cf4d` | `8367350866ba4b84a7f1b4179bf8c55c` | Ad-Free Settings |

*(Wait: that's 10 Light + 10 Dark = 20 UI screens!)*

### 4.3 Flow Screens Currently in Light Theme (39 Screens — Dark Variants Required in Build)
| Code | Screen Title | Stitch Screen ID | Module | Dark Gap? |
|---|---|---|---|---|
| `E01` | Splash & Language Choice | `241ea9aca7654a09a7ce9e2280c07b9c` | Auth / Multilingual | Needs Dark |
| `E03` | Registration & Ad Consent | `ee70d4ddc3244a678716a4f70e0d1771` | Auth / UMP Consent | Needs Dark |
| `E04` | Secure Login & States | `5bacf59413894c7ab8bf7a0faffbb0e8` | Auth | Needs Dark |
| `E05` | Recovery & Reset States | `a2b76073c60945c098ea64dd0749e615` | Auth | Needs Dark |
| `E06` | Signed-in Welcome | `8324189e3f744156bdc32873a839b7b8` | Auth | Needs Dark |
| `P01` | Edit Profile | `2539f6fafad641408e39e176b0499665` | User Privacy | Needs Dark |
| `P02` | Other Member & States | `3e3e92c10a2146d8a02236fc007eff38` | User Privacy | Needs Dark |
| `P04` | Search & Explore | `bb4a73da184c4bc2b9f07f8fcb99bcf6` | Social Feed | Needs Dark |
| `P05` | Notifications & Preferences | `6d525a3a7e8540d1adeb3250a0f83f79` | Notifications | Needs Dark |
| `P06` | All Tools & Settings | `c0aae7ee7efc405fbfd9cb42a61c0031` | Settings / Nav Hub | Needs Dark |
| `F01` | Post Composer & Variants | `d0b90909f9e84d59b944d6b1add36f12` | Post & Thread | Needs Dark |
| `F02` | Upload Progress & Failure States | `3acd979a9cca45ddb2be08ce238e716a` | Post / Video Pipeline | Needs Dark |
| `F03` | Post Detail & Threaded Replies | `e2a797e78455434f8939c6fa53e49a413` | Post & Thread | Needs Dark |
| `F04` | Repost & Share Sheet | `e9e4b0e7bf754b4f8d9ec5f2bcdc8600` | Post & Thread | Needs Dark |
| `F05` | Report Flow & Removal Placeholder | `9c13b1501adb49088a737ea4a9c2570b` | Moderation / Privacy | Needs Dark |
| `S01` | Story Creation & Preview | `1a1fa2e6f72d4dc4ac9b500e9885101d` | Stories | Needs Dark |
| `S02` | Story Viewer & Controls | `09e9402158214a81934906b747465bea` | Stories | Needs Dark |
| `S03` | Short-Video Picker & Reel Preview | `778504dba3864c8dbccb72f4ac193aad` | Reels | Needs Dark |
| `S04` | Reel Upload, Processing & Retry | `c864f7aa63e74741b90f90be9f1991e5` | Reels / Video Pipeline | Needs Dark |
| `S05` | Reels Extended & Comment Drawer | `a9d025cea7e74809a4ef62ee3aac7ee0` | Reels | Needs Dark |
| `V01` | Videos Hub | `b9fdc492b97549209ce620c183451ec8` | Channels / Long Video | Needs Dark |
| `V02` | Video Player & Up Next | `f5f1b54b33704dcd940f0b1d3e1687a2` | Channels / Long Video | Needs Dark |
| `V03` | Channel Page | `25c013902cec48e898fae6f2d0f55996` | Channels | Needs Dark |
| `V04` | Video Upload & Metadata | `092b04c6144c4327a59ee4850b4883e3` | Channels / Video Pipeline | Needs Dark |
| `C01` | Inbox & Message Requests | `a367e2f742704bebaa816d07aa5c310a` | Messaging | Needs Dark |
| `C02` | Chat Thread & Media | `99a462e79014400fa02392d3c5fd93d8` | Messaging | Needs Dark |
| `C03` | Message Request & Safety Controls | `ac8c684bea9f498ba2c5f2716cdba949` | Messaging | Needs Dark |
| `C04` | Chat Settings & Messaging Lock | `15253489b0644382b218d0ae65c79530` | Messaging Lock | Needs Dark |
| `G01` | Community Detail & Feed | `0863e30e057e41c08fda9ca4cd481c21` | Communities | Needs Dark |
| `G02` | Create Community | `16bcdf5399844527bddf9927c46bfbf9` | Communities | Needs Dark |
| `G03` | Community Members & Moderation | `3015357e036d4c9a98632f076748df4b` | Communities | Needs Dark |
| `G04` | Community Settings & Leave | `95a467720b734b6faf58d2671df833f7` | Communities | Needs Dark |
| `EV01` | Events & Challenges Hub | `143882587b8e4e22bf5712b375a833ee` | Events & Challenges | Needs Dark |
| `EV02` | Event Detail & RSVP | `9e2d8d9fbef6495a94d9352aca5c0607` | Events | Needs Dark |
| `EV03` | Challenge Detail & Entries | `30ff9c788e684e45852a7ccb061b3da0` | Challenges | Needs Dark |
| `EV04` | Create Event | `611e7e596d8f40ee8a881812e25a69ea` | Events | Needs Dark |
| `L01` | Learn & Courses Hub | `de3f979ccb634604a68e8cbe30f29969` | LMS | Needs Dark |
| `L02` | Course Detail & Syllabus | `4306116a8ccb425ab8476cdf4c17db7e` | LMS | Needs Dark |
| `L04` | Quiz & Certificate | `0f387664ea654b59bd666c5d3853b887` | LMS | Needs Dark |

---

## 5. Excluded Stitch Screens (`CR01–CR04` — DO NOT BUILD)

Per the Revised ₹3,80,000 Quotation (10 Dec 2026), **Creator Monetization, Creator Profiles, Tips, and Payouts/Withdrawals are OUT OF SCOPE** and MUST NOT be implemented in Mobile, Web, or Backend:

| Excluded Code | Light ID (Excluded) | Dark ID (Excluded) | Reason |
|---|---|---|---|
| `CR01` Creator Monetization Hub | `dfc03da2a50c4026ab1aae9c427c15c2` | `a5884688a1cd4432849fb3124637fa0b` | Dedicated Creator Ecosystem & Cash Wallet removed from scope |
| `CR02` Tips & Supporter Checkout | `af31deabee0641b1b3cddcb261c286dd` | `b15b2bdd2f1841ee930ed3149c8d79f8` | Creator Tips & Wallet removed from scope |
| `CR03` Payout & Withdrawal | `9f76864e2f5e41338b13ac8243a1d2f0` | `602e92a0c47348d0b184f5748ae229b8` | Cash Withdrawals explicitly excluded |
| `CR04` Monetization Eligibility & Settings | `25cae85ff8894096a424e09d889751a9` | `34075db23b594948ba55b31706069a2e` | Dedicated Creator Tier excluded |

*(Note: 20 Light/Dark matched + 39 Light-only + 8 Excluded CR01–CR04 = 67 UI screens + 4 image/brand assets = 71 total entries in Stitch project `7090709111570468803`.)*

---

## 6. Newly Required Gap Screens (To Generate & Implement in Light + Dark)

These screens cover included quotation features that have missing Stitch frames or dedicated Web portals:

| Gap Code | Screen / Surface Name | Platform(s) | Dual Theme | Scope Mapping |
|---|---|---|---|---|
| `SUB01` | Subscription Plans & Multi-Gateway Checkout | Mobile + Web | Light + Dark | Free vs Premium Monthly/Yearly; Google Play Billing (`expo-iap`), Apple StoreKit 2, India Razorpay/Cashfree (`INR`), Nepal eSewa/Khalti (`NPR`), Billing History (`SUB02`) |
| `AI01` | Dalle Text AI Assistant | Mobile + Web | Light + Dark | Text-only conversational AI (`en`/`hi`/`ne`), streaming output, daily quota indicator |
| `PZ01` | Puzzles, Tasks & Quiz Challenges Hub | Mobile + Web | Light + Dark | Section 14A: Daily/Weekly Puzzles, Tasks, Quiz Challenges, Streaks, Badges & Leaderboard (non-monetary) |
| `P03` | Followers / Following & Blocked List | Mobile + Web | Light + Dark | Completes `P01–P06` sequence |
| `L03` | Lesson Player (Video & Article View) | Mobile + Web | Light + Dark | Completes `L01–L04` sequence |
| `V05` | Watch History Management | Mobile + Web | Light + Dark | Resume & clear long-video history |
| `W_*` | Customer Web Desktop Layouts (`W_REELS`, `W_CHAT`, `W_LEARN`, `W_EVENTS`, `W_COMMUNITIES`, `W_VIDEO`) | `apps/customer-web` | Light + Dark | Desktop responsive `640px` center column / split-pane inbox |
| `ADM01–ADM08` | Super Admin Panel (`ADM_LOGIN_MFA`, `ADM_OVERVIEW`, `ADM_USERS`, `ADM_MODERATION`, `ADM_ADMOB_CONFIG`, `ADM_ADS_REVIEW`, `ADM_SUBSCRIPTIONS_PAYMENTS`, `ADM_CHALLENGES_LMS`) | `apps/super-admin` | Light + Dark | Separate auth boundary, INR/NPR separated revenue totals, AdMob Reporting & SSV controls |
| `ADV01–ADV05` | Advertiser Dashboard (`ADV_LOGIN`, `ADV_CAMPAIGNS`, `ADV_CREATE_AD`, `ADV_CHECKOUT_IN_NP`, `ADV_PERFORMANCE`) | `apps/advertiser-dashboard` | Light + Dark | Manual campaign lifecycle, Location/Category targeting, Impressions/Clicks/Revenue (no auto-budgeting/RTB) |

---

## 7. Newly Generated Stitch Screens (Phase 1 — Project `7090709111570468803`)

Generated via Stitch MCP using Light (`assets/7e0951fb5e4b4fa39e75e25e09220523`) and Dark (`assets/40e1a9d8dd704512ad43eb1cfca99903`) design systems:

| Screen Title | Screenshot Resource (`download_file`) | HTML Resource (`download_file`) |
|---|---|---|
| `SUB01` Subscription Plans & Billing (Light) | `projects/7090709111570468803/files/b37d13af750f4bef9988efc1b543802e` | `projects/7090709111570468803/files/34cd778f88624edaada7a7a9ec33863f` |
| `SUB01` Subscription Plans & Billing (Dark) | `projects/7090709111570468803/files/8ee58298e6a34140afc3d1d9490cfe60` | `projects/7090709111570468803/files/5da2e47db2d849f481bbf11600a8e019` |
| `AI01` Dalle AI Text Assistant (Light) | `projects/7090709111570468803/files/c2a337828a5045358e519cc27422214d` | `projects/7090709111570468803/files/20a363e6fc514b2597c5fbac864e54f9` |
| `AI01` Dalle AI Text Assistant (Dark) | `projects/7090709111570468803/files/be7222dc6c884161a497e1c27b4ab933` | `projects/7090709111570468803/files/ab082ae499304031b15cd7cccd399e74` |
| `PZ01` Puzzles Tasks & Quiz Challenges (Light) | `projects/7090709111570468803/files/e7fc770236e64511a0c01fbae330d619` | `projects/7090709111570468803/files/a110a9ff81e04fdc9de5b44cd297c207` |
| `PZ01` Puzzles Tasks & Quiz Challenges (Dark) | `projects/7090709111570468803/files/9da455516f0b48bcac3bd5d7fb68fbf2` | `projects/7090709111570468803/files/07f92ce5faa046eeb8ca5a338a0add23` |
| `E02` Verification & Profile Setup (Light) | `projects/7090709111570468803/files/a13c482805c7470da52328aad13595fb` | `projects/7090709111570468803/files/849254661e82458fa7b518b91902982f` |
| `P03` Followers Following & Follow Requests (Light) | `projects/7090709111570468803/files/dfe642a0a3064ea5bfb2ac9409a14cde` | `projects/7090709111570468803/files/ebc537243902461` *(prefix)* |
| `L03` Course Lesson Player & Progress (Light) | `projects/7090709111570468803/files/33319231794c4660ab202bf40ddafdd7` | `projects/7090709111570468803/files/5205b6cc5c124ef0b673218a6b476158` |
| `ST01` Legal, Privacy & Account Deletion (Light) | `projects/7090709111570468803/files/68aefd04dd7c4465a86dca5299248137` | Generated in session `16929533112591941275` |
| `W02` Customer Web — Dalle AI & Challenges (Light) | `projects/7090709111570468803/files/2e98894ed1784bf4a909e80fd7a4b4e7` | Generated in session `15296025614030389632` |
| `W02` Customer Web — Dalle AI & Challenges (Dark) | `projects/7090709111570468803/files/383f435cb1124f6a9937c0164eecadab` | Generated in session `13206712395069215069` |
| `ADV01` Advertiser Dashboard — Campaigns & Analytics (Light) | `projects/7090709111570468803/files/99faa8c713104f40b36a544ecc87d6e8` | `projects/7090709111570468803/files/7de03635e1a0481b8a816e2a968cec8b` |
| `ADV01` Advertiser Dashboard — Campaigns & Analytics (Dark) | `projects/7090709111570468803/files/9695ae4938564b9db20899f62757ad4c` | Generated in session `9690920810429561409` |
| `ADM01` Super Admin Panel — Overview & Moderation (Light) | `projects/7090709111570468803/files/cab39d95cd6f49fa85dad3a7f3cfc109` | `projects/7090709111570468803/files/97f7caeac9e240b8b69bbe89b041c504` |
| `ADM01` Super Admin Panel — Overview & Moderation (Dark) | `projects/7090709111570468803/files/ebff091c7ea344dcbe89e3d0f2626c62` | Generated in session `8134480531600536943` |
| `ADM02` Super Admin Panel — AdMob, Rewards & Payments (Light) | `projects/7090709111570468803/files/564520e472e2482eae5ebb7b6f3c8deb` | `projects/7090709111570468803/files/9857e6049ae04ab3a3c1a0257400358d` |
