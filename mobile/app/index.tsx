import { useEffect, useState } from 'react';
import { Redirect, type Href } from 'expo-router';
import { loadPendingShareLink } from '../lib/shareDeepLinkStorage';
import { loadPendingRewind } from '../lib/rewindDeepLinkStorage';
import { AppLoadingSkeleton } from '../src/components/AppLoadingSkeleton';

/**
 * Root entry: defer tabs redirect when a share deep link is pending so
 * `useShareDeepLink` can navigate to /event or /review first. Also restore
 * a pending Rewind launch after auth.
 */
export default function Index() {
  const [redirect, setRedirect] = useState<Href | 'pending' | null>(null);

  useEffect(() => {
    void (async () => {
      const share = await loadPendingShareLink();
      if (share) {
        setRedirect('pending');
        return;
      }
      const rewind = await loadPendingRewind();
      if (rewind?.autoLaunch) {
        setRedirect(`/rewind?year=${rewind.year}` as Href);
        return;
      }
      setRedirect('/(tabs)');
    })();
  }, []);

  if (redirect === null) {
    return <AppLoadingSkeleton />;
  }

  if (redirect === 'pending') {
    return null;
  }

  return <Redirect href={redirect} />;
}
