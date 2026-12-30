import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import type { ModelRouteHarnessV1 } from '@happier-dev/protocol';

import { SETTINGS_TEXT_INPUT_METRICS } from '@/components/ui/forms/settingsTextInputMetrics';
import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Text, TextInput } from '@/components/ui/text/Text';
import { t } from '@/text';

const styles = StyleSheet.create((theme) => ({
    field: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 },
    label: { color: theme.colors.text.secondary, fontSize: 13, fontWeight: '600' },
    input: {
        backgroundColor: theme.colors.input.background,
        borderRadius: 10,
        borderWidth: 0.5,
        borderColor: theme.colors.border.default,
        color: theme.colors.input.text,
        paddingHorizontal: 12,
        paddingVertical: 10,
        ...SETTINGS_TEXT_INPUT_METRICS,
    },
}));

/** The program that new chats with this route start in. */
export const ModelRouteRunWithGroup = React.memo(function ModelRouteRunWithGroup(props: Readonly<{
    /** Name of the custom agent's own program. */
    ownProgram: string;
    harness: ModelRouteHarnessV1;
    contextText: string;
    onHarnessChange: (harness: ModelRouteHarnessV1) => void;
    onContextChange: (text: string) => void;
}>) {
    const { theme } = useUnistyles();
    const choice = (harness: ModelRouteHarnessV1, title: string) => (
        <Item
            testID={`settings.modelRoute.runWith.${harness}`}
            title={title}
            selected={props.harness === harness}
            rightElement={props.harness === harness ? <Icon name="check" size={20} color={theme.colors.accent.blue} /> : null}
            showChevron={false}
            onPress={() => props.onHarnessChange(harness)}
        />
    );
    return (
        <ItemGroup title={t('settingsModelRoutes.runWithTitle')} footer={t('settingsModelRoutes.runWithFooter')}>
            {choice('agent', props.ownProgram)}
            {choice('opencode', 'OpenCode')}
            {props.harness === 'opencode' ? (
                <View style={styles.field}>
                    <Text style={styles.label}>{t('settingsModelRoutes.fieldContext')}</Text>
                    <TextInput
                        testID="settings.modelRoute.contextWindow"
                        accessibilityLabel={t('settingsModelRoutes.fieldContext')}
                        style={styles.input}
                        value={props.contextText}
                        keyboardType="number-pad"
                        onChangeText={props.onContextChange}
                    />
                </View>
            ) : null}
        </ItemGroup>
    );
});
