import { Platform } from 'react-native';
import { TestIds } from 'react-native-google-mobile-ads';

/**
 * AdMob ad units of Kubbo3D (AdMob → Apps → Kubbo3D → Bloques de anuncios).
 * Development builds always show Google's test ads (never click real ones); a release build with an empty unit shows none.
 * The app ids themselves go in app.json (plugin react-native-google-mobile-ads).
 */
const UNITS = {
  android: {
    banner: 'ca-app-pub-4677435818964998/6569742652',
    interstitial: 'ca-app-pub-4677435818964998/5256660987',
    rewarded: 'ca-app-pub-4677435818964998/8334250465',
  },
  ios: { banner: '', interstitial: '', rewarded: '' },
};

const mine = Platform.OS === 'ios' ? UNITS.ios : UNITS.android;

export const AD_UNITS = {
  banner: __DEV__ ? TestIds.ADAPTIVE_BANNER : mine.banner,
  interstitial: __DEV__ ? TestIds.INTERSTITIAL : mine.interstitial,
  rewarded: __DEV__ ? TestIds.REWARDED : mine.rewarded,
};

/** Least time between two full-screen ads, so opening several tools in a row does not show one each time. */
export const INTERSTITIAL_GAP_MS = 2 * 60 * 1000;
