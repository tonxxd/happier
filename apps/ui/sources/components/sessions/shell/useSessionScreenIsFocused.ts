import * as ReactNavigation from 'expo-router/build/react-navigation/native/index';

export function useSessionScreenIsFocused(): boolean {
    const useIsFocused = (ReactNavigation as { useIsFocused?: () => boolean }).useIsFocused;
    return typeof useIsFocused === 'function' ? useIsFocused() : true;
}
