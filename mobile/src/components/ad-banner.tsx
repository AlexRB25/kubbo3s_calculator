import { useState } from 'react';
import { View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';

import { Colors } from '@/constants/theme';
import { AD_UNITS } from '@/lib/ads';
import { useAds } from '@/store/ads';

/** A banner across the bottom of the screen, only for the free plan. Takes no room until an ad has loaded. */
export function AdBanner() {
  const { enabled } = useAds();
  const [failed, setFailed] = useState(false);
  if (!enabled || !AD_UNITS.banner || failed) return null;
  return (
    <View style={{ alignItems: 'center', backgroundColor: Colors.background, borderTopWidth: 1, borderTopColor: Colors.border }}>
      <BannerAd unitId={AD_UNITS.banner} size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER} onAdFailedToLoad={() => setFailed(true)} />
    </View>
  );
}
