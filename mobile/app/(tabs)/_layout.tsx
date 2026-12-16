import React, { useEffect } from 'react';
import { Tabs, useIsFocused } from 'expo-router';
import { Home, Users, Search, MessageCircle, User } from 'lucide-react-native';
import { usePalette } from '../../src/theme/themePreference';
import { SynthTabBar } from '../../src/components/navigation/SynthTabBar';
import { PushPrimer } from '../../src/components/PushPrimer';
import { TourOverlay } from '../../src/components/TourOverlay';
import { supabase } from '../../src/integrations/supabase/client';
import { shouldAutoOpenFeatureTour } from '../../lib/featureTour';
import { isTourActive, startTour } from '../../lib/tourProgress';

export default function TabLayout() {
  const palette = usePalette();
  // Tabs on top (no invite / rewind / profile screen pushed over them): starting the tour navigates to a tab.
  const focused = useIsFocused();
  // First time a new account reaches the app (right after onboarding): run the tutorial once.
  useEffect(() => {
    if (!focused) return;
    let cancelled = false;
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user || cancelled) return;
      if ((await shouldAutoOpenFeatureTour(user)) && !cancelled && !isTourActive()) startTour();
    })();
    return () => {
      cancelled = true;
    };
  }, [focused]);

  return (
    <>
    <Tabs
      tabBar={props => <SynthTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.brandPink500,
        tabBarInactiveTintColor: palette.neutral400,
        tabBarShowLabel: false,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ color, size }) => <Home color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="discover"
        options={{
          tabBarIcon: ({ color, size }) => <Users color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="post"
        options={{
          tabBarIcon: ({ color, size }) => <Search color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          tabBarIcon: ({ color, size }) => <MessageCircle color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarIcon: ({ color, size }) => <User color={color} size={size} />,
        }}
      />
      {/* Pushed from Discover / Post; not a tab bar destination */}
      <Tabs.Screen name="search" options={{ href: null }} />
    </Tabs>
    <TourOverlay />
    <PushPrimer />
    </>
  );
}
