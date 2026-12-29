import * as React from 'react';
import { Platform, Pressable, type ColorValue } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { t } from '@/text';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';

export const HeaderBackButton = React.memo(function HeaderBackButton(props: Readonly<{
    tintColor: ColorValue;
    onPress: () => void;
}>) {
    const { theme } = useUnistyles();
    return (
        <Pressable
            onPress={props.onPress}
            hitSlop={15}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
        >
            <Icon
                name={Platform.OS === 'ios' ? 'caret-left' : 'arrow-left'}
                size={24}
                color={typeof props.tintColor === 'string' ? props.tintColor : theme.colors.chrome.header.foreground}
            />
        </Pressable>
    );
});

/** The way back to the phone's home for its top-level pages, also when opened directly. */
export const HomeBackButton = React.memo(function HomeBackButton() {
    const router = useRouter();
    const navigation = useNavigation();
    const { theme } = useUnistyles();
    return (
        <HeaderBackButton
            tintColor={theme.colors.chrome.header.foreground}
            onPress={() => safeRouterBack({ router, navigation, fallbackHref: '/' })}
        />
    );
});
