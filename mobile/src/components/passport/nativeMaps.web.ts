// Web stub: react-native-maps calls codegenNativeComponent at import, which crashes react-native-web.
// PassportTravelMap only renders the map when Platform.OS !== 'web'.
const MapView = (() => null) as unknown as typeof import('react-native-maps').default;
export default MapView;
export const Marker = (() => null) as unknown as typeof import('react-native-maps').Marker;
export const PROVIDER_GOOGLE = 'google' as const;
