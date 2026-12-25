# NXHotel PMS — React Native Mobile App (Android & iOS)

Official React Native (Expo SDK 53) mobile app for **Hotel Receptionists** and **Hotel Owners / Admins**, built for Google Play Store and Apple App Store release.

## Run Locally
```bash
cd mobile
npm install
npx expo start
```
On the Login screen, tap the **Server URL** footer link to switch between Production (`https://nxhotel.nexisparkx.com`) and your local backend (`http://127.0.0.1:5001` or LAN IP).

## Store Build Commands (EAS)
1. Install EAS CLI once: `npm install -g eas-cli`
2. Login: `eas login`
3. Build Android Play Store Bundle (`.aab`):
   ```bash
   eas build --platform android --profile production
   ```
4. Build Apple App Store Binary (`.ipa`):
   ```bash
   eas build --platform ios --profile production
   ```
5. Submit directly to stores:
   ```bash
   eas submit --platform android
   eas submit --platform ios
   ```
