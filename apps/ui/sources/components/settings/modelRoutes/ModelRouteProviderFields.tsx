import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { SavedSecretPickerModal } from '@/components/ui/forms/valueRefs/SavedSecretPickerModal';
import { SETTINGS_TEXT_INPUT_METRICS } from '@/components/ui/forms/settingsTextInputMetrics';
import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { Text, TextInput } from '@/components/ui/text/Text';
import { Modal } from '@/modal';
import { useSetting } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { t } from '@/text';

import { parseModelRouteProviderDraft, type ModelRouteProviderDraft } from './modelRouteProviderDraft';
import { useModelRouteProviderTest } from './useModelRouteProviderTest';

const styles = StyleSheet.create((theme) => ({
    fields: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 },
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

type TextField = 'name' | 'baseUrl' | 'model' | 'waitSeconds';

export const ModelRouteProviderFields = React.memo(function ModelRouteProviderFields(props: Readonly<{
    draft: ModelRouteProviderDraft;
    machines: readonly Machine[];
    onChange: (next: ModelRouteProviderDraft) => void;
    testID: string;
}>) {
    const { draft, machines, onChange, testID } = props;
    const { theme } = useUnistyles();
    const secrets = useSetting('secrets');
    const parsed = React.useMemo(() => parseModelRouteProviderDraft(draft), [draft]);
    const { results, test } = useModelRouteProviderTest(machines, parsed);

    const { apiKey } = draft;
    const keyName = apiKey.t === 'literal'
        ? t('settings.mcpServersValueSourceLiteral')
        : secrets.find((secret) => secret.id === apiKey.secretId)?.name ?? t('settingsModelRoutes.keyMissing');

    const pickKey = () => {
        Modal.show({
            component: SavedSecretPickerModal,
            props: {
                selectedId: apiKey.t === 'savedSecret' ? apiKey.secretId : null,
                onSelectId: (id) => onChange({ ...draft, apiKey: { t: 'savedSecret', secretId: id ?? '' } }),
            },
            chrome: { kind: 'card', title: t('settings.mcpServersPickSecretTitle'), dimensions: { size: 'lg' } },
            closeOnBackdrop: true,
        });
    };

    const field = (name: TextField, label: string, options?: Partial<React.ComponentProps<typeof TextInput>>) => (
        <>
            <Text style={styles.label}>{label}</Text>
            <TextInput
                testID={`${testID}.${name}`}
                accessibilityLabel={label}
                style={styles.input}
                value={draft[name]}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={(text) => onChange({ ...draft, [name]: text })}
                {...options}
            />
        </>
    );

    return (
        <View>
            <View style={styles.fields}>
                {field('name', t('settingsModelRoutes.fieldName'))}
                {field('baseUrl', t('settingsModelRoutes.fieldAddress'), { placeholder: 'https://api.example.com/v1', keyboardType: 'url' })}
                {field('model', t('settingsModelRoutes.fieldModel'))}
                {field('waitSeconds', t('settingsModelRoutes.fieldWait'), { keyboardType: 'decimal-pad' })}
            </View>
            <Item
                testID={`${testID}.key`}
                title={t('settingsModelRoutes.fieldKey')}
                subtitle={keyName}
                icon={<Icon name="key" size={29} color={theme.colors.accent.blue} />}
                onPress={pickKey}
            />
            {machines.length === 0 ? (
                <Item title={t('settingsModelRoutes.testTitle')} subtitle={t('settingsModelRoutes.testNoComputer')} mode="info" />
            ) : machines.map((machine) => (
                <Item
                    key={machine.id}
                    testID={`${testID}.test.${machine.id}`}
                    title={t('settingsModelRoutes.testFrom', {
                        computer: machine.metadata?.displayName || machine.metadata?.host || machine.id,
                    })}
                    subtitle={results[machine.id] ?? t(parsed ? 'settingsModelRoutes.testHint' : 'settingsModelRoutes.invalid')}
                    subtitleLines={0}
                    icon={<Icon name="lightning" size={29} color={theme.colors.accent.orange} />}
                    disabled={!parsed}
                    showChevron={false}
                    onPress={() => { void test(machine.id); }}
                />
            ))}
        </View>
    );
});
