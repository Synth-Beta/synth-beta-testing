import React, { Suspense } from 'react';
import type { EventMapProps } from './EventMapView';

// The map library is large and most visits never open a map, so it loads with the first one.
const EventMapView = React.lazy(() => import('./EventMapView').then((m) => ({ default: m.EventMap })));

export const EventMap: React.FC<EventMapProps> = (props) => (
  <Suspense fallback={<div className="h-full w-full" style={{ backgroundColor: 'var(--neutral-100)' }} />}>
    <EventMapView {...props} />
  </Suspense>
);
