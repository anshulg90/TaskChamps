# Task Champs (iPhone & Android)

React Native (Expo SDK 58) mobile app for **Multi-Family, Multi-Parent & Multi-Child** habit, task, brain quiz, and pocket-money tracking.

## 1. Setup New Database (Supabase)

1. Open your Supabase project → **SQL Editor → New Query**, and create `.env` from `.env.example` with your `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
2. Paste the entire contents of `supabase/setup_all.sql` and click **Run**.
   - Creates `families`, `profiles`, `tasks`, `daily_tasks`, `transactions`, `savings_goals`, `quiz_attempts`, `custom_quizzes`, `daily_spins`.
   - Seeds 1 Demo Family (`DEMO01`) with Dad (`dad@taskchamps.app` / `1234`), Mom (`mom@taskchamps.app` / `1234`), and 2 children (Niya PIN `1111`, Aarav PIN `2222`).
   - You can also tap **✨ New Family** inside the app to register your own separate family anytime!

## 2. Run on iPhone & Android

```powershell
cd D:\xampp\htdocs\task-champs
npm install
npm run type-check
npx expo start --clear
```

- **iPhone / Android Testing:** Install **Expo Go** (SDK 58) on your phone (same Wi-Fi) and scan the QR code!
- **APK / App Store Builds (from Windows):** Use `npx eas build --platform android` or `npx eas build --platform ios`.
