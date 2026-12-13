# Zoomle Fly — Complete API Endpoint Inventory

> **Prefix**: `/api/v1` · **Total Endpoints Cataloged**: 105+ endpoints across 18 resource groups.
> **Auth Realms**: `Public` (no JWT), `Customer` (`zoomle-customer`), `Advertiser` (`zoomle-advertiser`), `Admin` (`zoomle-admin`), `Provider` (signed webhook / Google SSV).

---

## 1. Health & Observability (`HealthModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health/live` | Public | Container liveness check |
| `GET` | `/health/ready` | Public | PostgreSQL + Redis readiness check |

## 2. Authentication & Sessions (`AuthModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | Register via email/phone + password |
| `POST` | `/auth/login` | Public | Login customer account |
| `POST` | `/auth/otp/request` | Public | Request email or SMS OTP |
| `POST` | `/auth/otp/verify` | Public | Verify OTP and authenticate/confirm |
| `POST` | `/auth/oauth/google` | Public | Google Sign-In ID token exchange |
| `POST` | `/auth/oauth/apple` | Public | Apple Sign-In identity token exchange |
| `POST` | `/auth/refresh` | Public | Rotate refresh token |
| `POST` | `/auth/logout` | Customer | Revoke current refresh session |
| `POST` | `/auth/logout-all` | Customer | Revoke all user sessions |
| `GET` | `/auth/sessions` | Customer | List active devices/sessions |
| `POST` | `/auth/password/forgot` | Public | Initiate password reset |
| `POST` | `/auth/password/reset` | Public | Complete password reset + revoke sessions |
| `POST` | `/auth/account/delete` | Customer | Request self-service account deletion |
| `POST` | `/admin/auth/login` | Public | Admin login (`admin` realm + MFA challenge) |
| `POST` | `/admin/auth/mfa/verify` | Admin | Verify TOTP MFA code |
| `POST` | `/advertiser/auth/register` | Public | Register advertiser account |
| `POST` | `/advertiser/auth/login` | Public | Advertiser portal login |

## 3. Users, Privacy, Social Graph & Search (`UsersModule`, `SocialGraphModule`, `SearchModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/users/me` | Customer | Current profile, privacy, language, theme, entitlement |
| `PATCH` | `/users/me` | Customer | Update profile, language (`en`/`hi`/`ne`), theme (`light`/`dark`), messaging lock |
| `GET` | `/users/:handle` | Customer/Public | Public/follower-filtered profile lookup |
| `POST` | `/users/:userId/follow` | Customer | Follow user or create follow request |
| `DELETE` | `/users/:userId/follow` | Customer | Unfollow user |
| `GET` | `/users/me/follow-requests` | Customer | List incoming private follow requests |
| `POST` | `/users/me/follow-requests/:requestId/respond` | Customer | Accept or reject follow request |
| `GET` | `/users/:userId/followers` | Customer | Cursor-paginated followers list |
| `GET` | `/users/:userId/following` | Customer | Cursor-paginated following list |
| `POST` | `/users/:userId/block` | Customer | Bidirectional user block |
| `DELETE` | `/users/:userId/block` | Customer | Unblock user |
| `POST` | `/users/:userId/mute` | Customer | Mute user from feeds |
| `DELETE` | `/users/:userId/mute` | Customer | Unmute user |
| `POST` | `/reports` | Customer | Submit content/user abuse report |
| `GET` | `/search` | Customer | Unified cursor search across entities (`scope`, `q`) |

## 4. Feed, Posts, Comments, Threads & Stories (`FeedModule`, `PostsModule`, `StoriesModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/feed/home` | Customer | Personalized Home Feed + AdMob/Custom Ad metadata |
| `GET` | `/feed/explore` | Customer | Trending/category Explore feed |
| `POST` | `/posts` | Customer | Create text/image/video/thread post |
| `GET` | `/posts/:postId` | Customer/Public | Post detail + thread chain |
| `PATCH` | `/posts/:postId` | Customer | Edit post caption/visibility |
| `DELETE` | `/posts/:postId` | Customer | Soft delete own post |
| `POST` / `DELETE` | `/posts/:postId/like` | Customer | Toggle like |
| `POST` / `DELETE` | `/posts/:postId/bookmark` | Customer | Toggle bookmark |
| `POST` / `DELETE` | `/posts/:postId/repost` | Customer | Create or remove repost/quote-repost |
| `GET` / `POST` | `/posts/:postId/comments` | Customer | List or create comment/reply |
| `POST` / `DELETE` | `/comments/:commentId/like` | Customer | Toggle comment like |
| `DELETE` | `/comments/:commentId` | Customer | Delete own comment |
| `GET` / `POST` | `/stories` | Customer | Fetch active <24h stories or publish story |
| `POST` | `/stories/:storyId/view` | Customer | Record story view |
| `GET` | `/stories/:storyId/views` | Customer | Author-only story viewer list |
| `DELETE` | `/stories/:storyId` | Customer | Delete own story |

## 5. Reels, Long Videos, Channels & Media (`VideosModule`, `ChannelsModule`, `MediaModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/reels` | Customer | Cursor-paginated Reels feed |
| `GET` | `/videos` | Customer | Long-form video library |
| `POST` | `/videos` | Customer | Publish Reel or Long Video referencing `media_asset` |
| `GET` | `/videos/:videoId` | Customer/Public | Video playback metadata & HLS URL |
| `POST` / `DELETE` | `/videos/:videoId/like` | Customer | Toggle video like |
| `PUT` | `/videos/:videoId/watch-progress` | Customer | Upsert playback position |
| `GET` / `DELETE` | `/videos/watch-history` | Customer | List or clear watch history |
| `POST` | `/channels` | Customer | Create channel on normal profile |
| `GET` / `PATCH` | `/channels/:channelId` | Customer | View or update own channel |
| `POST` / `DELETE` | `/channels/:channelId/subscribe` | Customer | Subscribe/unsubscribe channel |
| `POST` | `/media/presign` | Customer/Adv/Admin | Issue pre-signed S3/R2 PUT URL |
| `POST` | `/media/complete` | Customer/Adv/Admin | Confirm upload & queue `media-worker` |
| `GET` | `/media/:assetId/status` | Customer/Adv/Admin | Poll transcoding status |

## 6. 1:1 Messaging & Notifications (`MessagingModule`, `NotificationsModule`)
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/conversations` | Customer | List 1:1 inbox or open 1:1 conversation |
| `GET` / `POST` | `/conversations/:id/messages` | Customer | Cursor messages or send idempotent message |
| `GET` | `/conversations/search` | Customer | Search across 1:1 messages |
| `POST` | `/conversations/:id/read` | Customer | Mark messages read |
| `DELETE` | `/messages/:messageId` | Customer | Delete for me or unsend |
| `PUT` | `/conversations/:id/lock` | Customer | Configure per-thread lock metadata |
| `GET` | `/notifications` | Customer | List notifications |
| `POST` | `/notifications/read` | Customer | Mark notification(s) read |
| `POST` / `DELETE` | `/notifications/push-tokens` | Customer | Register/unregister FCM or APNs token |

## 7. Communities, LMS, Events, Challenges (14A) & Dalle AI
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/communities` | Customer | Browse or create community |
| `GET` / `PATCH` | `/communities/:id` | Customer | Community details or admin update |
| `POST` / `DELETE` | `/communities/:id/membership` | Customer | Join/request or leave community |
| `POST` | `/communities/:id/members/:userId/moderate` | Customer | Approve/kick/ban/promote (community roles) |
| `GET` | `/courses` | Customer | List published LMS courses |
| `GET` | `/courses/:courseId` | Customer | Course syllabus (sections & lessons) |
| `POST` | `/courses/:courseId/enroll` | Customer | Enroll in course |
| `POST` | `/courses/:courseId/lessons/:lessonId/complete` | Customer | Complete lesson & compute achievement |
| `GET` | `/courses/achievements/me` | Customer | List earned LMS achievements |
| `GET` / `POST` | `/events` | Customer | Browse or create event |
| `POST` | `/events/:eventId/register` | Customer | Atomic capacity-locked seat registration |
| `DELETE` | `/events/:eventId/register` | Customer | Cancel registration & release seat |
| `GET` | `/events/:eventId/attendees` | Customer | Organizer attendee list |
| `GET` | `/challenges` | Customer | List active puzzles, tasks & quizzes |
| `GET` | `/challenges/:id` | Customer | Challenge questions (without answer keys) |
| `POST` | `/challenges/:id/submit` | Customer | Grade submission & award non-cash XP/badges |
| `GET` | `/challenges/leaderboard` | Customer | Weekly & all-time XP leaderboard |
| `GET` / `POST` | `/ai/dalle/conversations` | Customer | List Dalle threads or send prompt |
| `GET` / `DELETE` | `/ai/dalle/conversations/:id` | Customer | View or delete Dalle history |
| `GET` | `/ai/dalle/quota` | Customer | Check remaining daily AI prompts |

## 8. Payments, Subscriptions, Custom Ads & Google AdMob
| Method | Path | Realm | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/payments/orders` | Customer/Adv | Create server-priced INR or NPR order |
| `POST` | `/payments/verify` | Customer/Adv | Verify eSewa/Khalti/Razorpay client callback S2S |
| `POST` | `/payments/webhooks/:gateway` | Provider | Signed webhooks (`razorpay`, `cashfree`, `esewa`, `khalti`) |
| `GET` | `/subscriptions/plans` | Public/Customer | Get Free, Premium Monthly & Yearly plans |
| `GET` | `/subscriptions/me` | Customer | Current unified entitlement & status |
| `POST` | `/subscriptions/iap/verify` | Customer | Verify Google Play Billing / StoreKit 2 receipt |
| `POST` | `/subscriptions/iap/webhooks/:store` | Provider | Play RTDN (Pub/Sub) & Apple App Store Server v2 |
| `GET` / `POST` | `/advertiser/campaigns` | Advertiser | List or create manual custom ad campaign |
| `POST` | `/advertiser/campaigns/:id/submit` | Advertiser | Submit campaign for Super Admin review |
| `POST` | `/advertiser/campaigns/:id/pause` | Advertiser | Manually pause/resume approved campaign |
| `GET` | `/advertiser/campaigns/:id/analytics` | Advertiser | Campaign impressions & clicks report |
| `GET` | `/ads/custom/serve` | Customer | Fetch geo/category-matched approved custom ad |
| `POST` | `/ads/custom/:id/events` | Customer | Track deduplicated impression or click |
| `GET` | `/ads/config` | Customer | Remote AdMob toggles, slots (5/10), 210s timer & pass status |
| `POST` | `/admob/reward-sessions` | Customer | Initialize Rewarded Ad-Free Reels session |
| `GET` | `/admob/ssv/callback` | Provider | Google AdMob SSV ECDSA P-256 verification callback |

## 9. Super Admin Console (`/api/v1/admin/*` — `Admin` Realm Only)
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/admin/dashboard/overview` | Platform KPIs, separated INR & NPR totals |
| `GET` / `PATCH` | `/admin/users` / `/admin/users/:id/status` | Search, suspend, or reinstate users |
| `GET` / `POST` | `/admin/reports` / `/admin/reports/:id/resolve` | Moderation queue & content removal |
| `POST` / `PUT` | `/admin/courses`, `/admin/challenges`, `/admin/events` | Curate LMS, Section 14A challenges & events |
| `GET` / `POST` | `/admin/custom-ads/pending`, `.../review`, `.../invoice-paid` | Manual ad review & invoice settlement |
| `GET` / `PUT` | `/admin/admob/config` | Update AdMob toggles, 210s timer & rewarded tiers |
| `GET` | `/admin/admob/reporting` | View synced AdMob Reporting API metrics |
| `GET` | `/admin/payments/ledgers` | Separated India (INR) & Nepal (NPR) ledger views |
| `GET` | `/admin/audit-logs` | Immutable audit trail search |
| `GET` / `POST` | `/admin/dlq`, `/admin/dlq/:id/replay` | Inspect and replay failed BullMQ jobs |
