# Zoomle Fly — Database Entity Relationship Diagrams (ERD)

> Grouped by domain for readability. Every entity and foreign-key relationship matches `DATABASE_SCHEMA.md`.

---

## 1. Identity, Profiles & Social Graph

```mermaid
erDiagram
    users ||--o{ user_auth_identities : has
    users ||--o{ user_sessions : owns
    users ||--|| user_profiles : has
    users ||--|| user_privacy_settings : configures
    users ||--o| admin_users : may_be
    users ||--o| advertiser_accounts : may_own
    users ||--o{ user_follows : follows
    users ||--o{ follow_requests : requests
    users ||--o{ user_blocks : blocks
    users ||--o{ user_mutes : mutes

    users {
        uuid id PK
        string email UK
        string phone_e164 UK
        string preferred_language
        string status
    }
    user_profiles {
        uuid user_id PK,FK
        string handle UK
        string display_name
        int followers_count
        int following_count
    }
    user_privacy_settings {
        uuid user_id PK,FK
        boolean is_private
        string messaging_lock_mode
    }
```

---

## 2. Content, Stories, Channels & Videos

```mermaid
erDiagram
    users ||--o{ posts : authors
    posts ||--o{ post_media : attaches
    media_assets ||--o{ post_media : backs
    posts ||--o{ post_likes : receives
    posts ||--o{ post_comments : has
    posts ||--o{ post_reposts : reposted_as
    posts ||--o{ post_hashtags : tagged
    hashtags ||--o{ post_hashtags : links

    users ||--o{ stories : creates
    stories ||--o{ story_views : viewed_by

    users ||--o{ channels : owns
    channels ||--o{ channel_subscriptions : has
    channels ||--o{ videos : publishes
    videos ||--o{ video_renditions : has
    videos ||--o{ video_watch_history : tracked_in
```

---

## 3. 1:1 Messaging & Notifications

```mermaid
erDiagram
    conversations ||--o{ conversation_participants : has_two
    users ||--o{ conversation_participants : joins
    conversations ||--o{ messages : contains
    users ||--o{ messages : sends
    messages ||--o{ message_attachments : attaches
    users ||--o{ message_locks : configures
    users ||--o{ notifications : receives
    users ||--o{ device_push_tokens : registers
```

---

## 4. Communities, LMS, Events, Challenges (14A) & Dalle AI

```mermaid
erDiagram
    communities ||--o{ community_members : has
    communities ||--o{ community_join_requests : receives
    communities ||--o{ posts : hosts

    courses ||--o{ course_sections : contains
    course_sections ||--o{ course_lessons : contains
    courses ||--o{ course_enrollments : enrolls
    course_enrollments ||--o{ lesson_progress : tracks
    courses ||--o{ course_achievements : awards

    events ||--o{ event_registrations : reserves

    challenges ||--o{ challenge_questions : defines
    challenges ||--o{ challenge_tasks : defines
    challenges ||--o{ challenge_attempts : graded_in
    users ||--|| user_challenge_stats : accumulates
    users ||--o{ user_badges : earns

    users ||--o{ ai_conversations : chats_with_dalle
    ai_conversations ||--o{ ai_messages : stores
    users ||--o{ ai_usage_quotas : metered_by
```

---

## 5. Payments (INR/NPR), Subscriptions, Custom Ads & AdMob SSV

```mermaid
erDiagram
    subscription_plans ||--o{ user_subscriptions : defines
    users ||--o{ user_subscriptions : holds
    users ||--|| subscription_entitlements : unlocks
    users ||--o{ iap_receipts : submits

    payment_orders ||--o{ payment_transactions : settles
    payment_orders ||--o{ currency_ledgers : records

    advertiser_accounts ||--o{ custom_ad_campaigns : creates
    ad_packages ||--o{ custom_ad_campaigns : prices
    custom_ad_campaigns ||--o{ custom_ad_creatives : renders
    custom_ad_campaigns ||--|| custom_ad_targets : targets
    custom_ad_campaigns ||--o{ custom_ad_events : tracks
    custom_ad_campaigns ||--o{ custom_ad_invoices : billed_by

    users ||--o{ admob_reward_sessions : initiates
    admob_reward_sessions ||--o{ admob_reward_events : verified_via_ssv
    users ||--o| ad_free_passes : earns
```
