import { useNavigation } from 'expo-router';
import type { NavigationProp, NavigationState, ParamListBase } from '@react-navigation/native';

/** Navigation for a tab screen, typed so addListener('tabPress', ...) compiles. */
type TabNavigation = NavigationProp<
  ParamListBase,
  string,
  string | undefined,
  NavigationState,
  object,
  { tabPress: { data: undefined; canPreventDefault: true } }
>;

export const useTabNavigation = () => useNavigation<TabNavigation>();
