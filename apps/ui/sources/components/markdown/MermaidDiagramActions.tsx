import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { CopiedPill } from '@/components/ui/copy/CopiedPill';
import { useTemporaryCopyFeedback } from '@/components/ui/copy/useTemporaryCopyFeedback';
import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { Modal } from '@/modal';
import { t } from '@/text';
import { setClipboardStringSafe } from '@/utils/ui/clipboard';

/** The buttons over a drawn diagram, shared by the web and native renderers. */
export const MermaidDiagramActions = React.memo(function MermaidDiagramActions(props: Readonly<{
    content: string;
    onOpenFullScreen: () => void;
}>) {
    const copyFeedback = useTemporaryCopyFeedback();

    const copyMermaid = React.useCallback(async () => {
        const copied = await setClipboardStringSafe(props.content);
        if (copied) {
            copyFeedback.markCopied('mermaid');
            return;
        }
        Modal.alert(t('common.error'), t('markdown.copyFailed'), [{ text: t('common.ok'), style: 'cancel' }]);
    }, [copyFeedback, props.content]);

    return (
        <View style={styles.actions}>
            <Pressable
                testID="mermaid-fullscreen-button"
                accessibilityRole="button"
                accessibilityLabel={t('markdown.openDiagramFullScreen')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 3 }}
                style={styles.button}
                onPress={props.onOpenFullScreen}
            >
                <Icon name="arrows-out" size={16} color={styles.icon.color} />
            </Pressable>
            <Pressable
                testID="mermaid-copy-button"
                accessibilityRole="button"
                hitSlop={{ top: 8, bottom: 8, left: 3, right: 8 }}
                style={styles.button}
                onPress={copyMermaid}
            >
                {copyFeedback.isCopied('mermaid') ? (
                    <CopiedPill visible testID="mermaid-copy-feedback" />
                ) : (
                    <Text style={styles.buttonText}>{t('common.copy')}</Text>
                )}
            </Pressable>
        </View>
    );
});

const styles = StyleSheet.create((theme) => ({
    actions: {
        position: 'absolute',
        top: 8,
        right: 8,
        zIndex: 10,
        flexDirection: 'row',
        gap: 6,
        opacity: 0.9,
    },
    button: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surface.inset,
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
    },
    buttonText: {
        ...Typography.default('semiBold'),
        color: theme.colors.text.primary,
        fontSize: 12,
    },
    icon: {
        color: theme.colors.text.primary,
    },
}));
