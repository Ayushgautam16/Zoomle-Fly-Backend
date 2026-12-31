# Zoomlefly — Next Steps (Post V1.4)

1. **Developer Action — Provision Render + Upstash:**
   - Deploy `Zoomle-Fly-Backend/render.yaml` (`APP_ENV=staging`, `NODE_ENV=production`, `COOKIE_SAMESITE=none`, `COOKIE_SECURE=true`, `DEMO_AUTO_LOGIN_ENABLED=true`) with Upstash RESP TCP Redis (`rediss://...`).
   - Supply the live HTTPS API URL (`https://...onrender.com`).
2. **Remote Deploy & Client APK `v1.1` (Immediate Once URL Arrives):**
   - Deploy `customer-web` (`.open-next/worker.js`), `super-admin` (`out/`), and `advertiser-dashboard` (`out/`) under `cf --profile zoomlefly`.
   - Verify remote `health/ready`, `demo-session`, cross-site cookie Admin MFA, and `TEST-01..10` + `SEC-MEDIA`.
   - Build privately-signed remote **`Zoomlefly-UAT-v1.1.apk`** (`~/.zoomlefly-keys/zoomlefly-uat.jks`, zero `localhost`/`10.0.2.2`), verify with Metro OFF, record fresh demos, and package `Zoomlefly_Client_UAT_Delivery_v1.1.zip`.
3. **Optional / External:** Live Zora AI key, INR/NPR gateways, AdMob IDs/SSV approval, Play/StoreKit billing, FCM/APNs, persistent BullMQ worker host, full Xcode iOS build, physical OEM QA, load/pen-test, 3 missing historical PDFs.
