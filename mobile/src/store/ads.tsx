import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import mobileAds, { AdEventType, AdsConsent, InterstitialAd, RewardedAd, RewardedAdEventType } from 'react-native-google-mobile-ads';

import { AD_UNITS, INTERSTITIAL_GAP_MS } from '@/lib/ads';
import { supabase } from '@/lib/supabase';
import { useData } from '@/store/data';

type AdsState = {
  /** True when this user sees ads: free plan, in their own shop, and the SDK is ready. */
  enabled: boolean;
  /** Shows a full-screen ad if one is ready (and none was shown lately); resolves once it is closed. */
  showInterstitial: () => Promise<void>;
  /**
   * Loads and shows a rewarded video. Resolves true when it was watched to the end; Google then tells the
   * web server, which adds one download this month (it can take a few seconds to count).
   */
  watchForDownload: () => Promise<boolean>;
};

const AdsContext = createContext<AdsState>({ enabled: false, showInterstitial: async () => {}, watchForDownload: async () => false });

export function useAds(): AdsState {
  return use(AdsContext);
}

/** Ads only for the free plan. Collaborators of someone else's shop never see them (only paid plans have collaborators). */
export function AdsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const { shop } = useData();
  const ownShop = !shop || shop.role === 'owner';
  const [free, setFree] = useState(false);
  const [ready, setReady] = useState(false);
  const interstitial = useRef<InterstitialAd | null>(null);
  const loaded = useRef(false);
  const lastShown = useRef(0);

  // The plan is read once per session; changing plan takes effect the next time the app opens.
  useEffect(() => {
    let current = true;
    supabase
      .rpc('my_plan')
      .then(({ data }) => {
        const id = (data as { plan?: { id?: string } } | null)?.plan?.id;
        if (current) setFree(!id || id === 'free');
      })
      .then(undefined, () => {});
    return () => {
      current = false;
    };
  }, []);

  const wanted = free && ownShop;

  // Consent first (Google asks only where the law requires it), then the SDK.
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    (async () => {
      try {
        const consent = await AdsConsent.gatherConsent().catch(() => null);
        if (consent && !consent.canRequestAds) return;
        await mobileAds().initialize();
        if (current) setReady(true);
      } catch {
        // Without the SDK the app simply shows no ads.
      }
    })();
    return () => {
      current = false;
    };
  }, [wanted]);

  // One full-screen ad is kept loaded; a new one loads after each is closed.
  useEffect(() => {
    if (!ready || !wanted || !AD_UNITS.interstitial) return;
    const ad = InterstitialAd.createForAdRequest(AD_UNITS.interstitial);
    interstitial.current = ad;
    const offLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
      loaded.current = true;
    });
    const offClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      loaded.current = false;
      ad.load();
    });
    const offError = ad.addAdEventListener(AdEventType.ERROR, () => {
      loaded.current = false;
    });
    ad.load();
    return () => {
      offLoaded();
      offClosed();
      offError();
      interstitial.current = null;
      loaded.current = false;
    };
  }, [ready, wanted]);

  const enabled = ready && wanted;

  const showInterstitial = useCallback(async () => {
    const ad = interstitial.current;
    if (!enabled || !ad) return;
    if (!loaded.current) {
      // Probably still loading, or the last load failed: try again for next time.
      try {
        ad.load();
      } catch {}
      return;
    }
    if (Date.now() - lastShown.current < INTERSTITIAL_GAP_MS) return;
    lastShown.current = Date.now();
    await new Promise<void>((resolve) => {
      const done = () => {
        offClosed();
        offError();
        resolve();
      };
      const offClosed = ad.addAdEventListener(AdEventType.CLOSED, done);
      const offError = ad.addAdEventListener(AdEventType.ERROR, done);
      ad.show().catch(done);
    });
  }, [enabled]);

  const watchForDownload = useCallback(async () => {
    if (!enabled || !AD_UNITS.rewarded) return false;
    const ad = RewardedAd.createForAdRequest(AD_UNITS.rewarded, { serverSideVerificationOptions: { userId } });
    return new Promise<boolean>((resolve) => {
      let earned = false;
      const offs: (() => void)[] = [];
      const finish = (value: boolean) => {
        offs.forEach((off) => off());
        resolve(value);
      };
      offs.push(ad.addAdEventListener(RewardedAdEventType.LOADED, () => ad.show().catch(() => finish(false))));
      offs.push(ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => (earned = true)));
      offs.push(ad.addAdEventListener(AdEventType.CLOSED, () => finish(earned)));
      offs.push(ad.addAdEventListener(AdEventType.ERROR, () => finish(false)));
      ad.load();
    });
  }, [enabled, userId]);

  return <AdsContext value={{ enabled, showInterstitial, watchForDownload }}>{children}</AdsContext>;
}
