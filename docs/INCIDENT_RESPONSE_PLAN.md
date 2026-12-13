# Incident Response Plan (IRP)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Security, Financial, Availability & Moderation Incident Triage, Containment & Recovery  
> **Applies To**: Patkar Infotech Engineering/On-Call (including 90-day support window), Client Owner (Mr. Lokesh Rawal)

---

## 1. Severity Classification & SLAs

| Severity | Definition | Initial Response SLA | Update Cadence | Escalation |
|---|---|---|---|---|
| **P0 (Critical)** | Active data breach, exposed secret/DB, payment/ledger corruption, forged SSV mass-exploit, CSAM incident, complete platform outage | **<= 15 minutes** | Every 30 min | Lead Engineer, Security Lead, Client Owner |
| **P1 (High)** | Payment gateway outage (India or Nepal), Play/Apple IAP verification failing, AdMob crash/policy violation risk, partial service outage | **<= 1 hour** | Every 2 hours | Backend Lead, Infra Lead |
| **P2 (Medium)** | Single non-critical module failure (e.g., AdMob Reporting API sync delay, Dalle AI timeout, media transcode backlog) | **<= 4 hours** | Every 12 hours | Module Owner |
| **P3 (Low)** | Minor UI defect, non-blocking localization typo, isolated single-user support issue | **Next business day** | Daily | Support / Triage |

---

## 2. Standard 6-Phase Response Lifecycle

1. **Detect & Triage**: Alert fires via OpenTelemetry/Prometheus, Pino error spike, ledger reconciliation mismatch, or user/moderator report. Assign **Incident Commander (IC)** and open incident log.
2. **Contain (Stop the Bleeding)**:
   - Use Super Admin **Feature Flags / Kill-Switches** before deploying code (e.g., disable Rewarded SSV, disable AdMob format, pause Custom Ad campaign, switch India gateway Razorpay <-> Cashfree, revoke compromised sessions).
3. **Eradicate**: Patch vulnerability, rotate compromised credentials, purge malicious assets, and verify fix in staging.
4. **Recover**: Restore clean state from verified backups/reconciliation jobs, re-enable traffic gradually, verify `INR`/`NPR` ledger zero-sum integrity.
5. **Communicate**: Notify affected users / client / regulatory authorities (India CERT-In 6-hour cyber incident reporting guideline where applicable; Google Play / Apple if store binary compromised).
6. **Post-Incident Review (Blameless Postmortem)**: Within 48 hours for P0/P1, document root cause, timeline, detection gap, and preventive test added to [SECURITY_TEST_MATRIX.md](./SECURITY_TEST_MATRIX.md).

---

## 3. Domain-Specific Playbooks

### 3.1 Playbook A: Payment Gateway / IAP Webhook Secret Compromise
1. **Immediate Containment**: Rotate compromised webhook secret / gateway API key in Razorpay/Cashfree/eSewa/Khalti/Play/Apple Console and Secret Manager (`< 15 min`).
2. **Audit Window**: Query `payment_webhook_events`, `payment_orders`, and `ledger_journals` created after suspected compromise timestamp.
3. **Cross-Verify**: Run S2S reconciliation against gateway/store APIs for every settled order in that window; revoke any fraudulent entitlements and post compensating ledger entries.

### 3.2 Playbook B: AdMob SSV Abuse or Policy / Invalid Traffic Spike
1. **Immediate Containment**: Toggle `rewardedReelsEnabled = false` in `apps/super-admin` -> mobile clients stop loading rewarded ads within `<= 5 min` TTL.
2. **Forensic Check**: Inspect `admob_ssv_events` for abnormal `user_id` velocity, emulator clusters, or signature failures (`ADMOB_SSV_INVALID_SIGNATURE`).
3. **Remediate**: Ban abusive accounts, revoke illegitimate `ad_free_reels_entitlements`, tighten daily grant caps, and re-enable once verified.

### 3.3 Playbook C: PII Leak / Database Credential Exposure
1. Rotate `DATABASE_URL`, `REDIS_PASSWORD`, JWT signing keys, and `MASTER_ENCRYPTION_KEY` immediately; invalidate all active `user_sessions` (forcing re-login across mobile & web).
2. Preserve immutable Pino/access logs and audit trail for forensic root cause.
3. Notify Client Owner and prepare statutory breach notification if PII (`email`/`phone`/private messages) was exfiltrated.

### 3.4 Playbook D: CSAM / Severe Illegal Content Detected
1. Immediately quarantine asset (`public-media` cache purge + remove CDN object) and permanently ban uploader account + device/identifier hashes.
2. Preserve minimal required forensic metadata in restricted legal-hold bucket per counsel guidance; file mandatory statutory report (e.g., NCMEC CyberTipline / local cyber crime cell) as directed by legal/client owner.
