import React, { useCallback, useMemo, useState } from 'react';
import { Image, type ImageProps, type ImageStyle } from 'expo-image';
import { resolveFeedImageUri } from '../utils/eventImages';

const DEFAULT_PLACEHOLDER = require('../../assets/Synth_Placeholder.png');

function isAllowedRemoteUri(uri: string): boolean {
  const u = uri.trim();
  return u.startsWith('http://') || u.startsWith('https://') || u.startsWith('file://');
}

export type SafeImageProps = Omit<ImageProps, 'source'> & {
  uri?: string | null;
  style?: ImageStyle;
  placeholderSource?: number;
};

/**
 * Remote image with JamBase placeholder filtering and bundled fallback on load failure.
 */
export function SafeImage({
  uri,
  style,
  contentFit = 'cover',
  placeholderSource = DEFAULT_PLACEHOLDER,
  ...rest
}: SafeImageProps) {
  // Stores the failed URI, not a flag: recycled list cells reuse this component for other images.
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const cleaned = useMemo(() => {
    const c = resolveFeedImageUri(uri);
    return c && isAllowedRemoteUri(c) ? c : null;
  }, [uri]);
  const resolved = cleaned && cleaned !== failedUri ? cleaned : null;

  const onError = useCallback(() => {
    setFailedUri(cleaned);
  }, [cleaned]);

  const source = resolved ? { uri: resolved } : placeholderSource;

  return (
    <Image
      {...rest}
      source={source}
      style={style}
      contentFit={contentFit}
      onError={onError}
      recyclingKey={resolved ?? 'placeholder'}
    />
  );
}
