import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { Modal } from '@/modal';
import { t } from '@/text';
import { MermaidDiagramActions } from './MermaidDiagramActions';
import { sanitizeRenderedMermaidSvg } from './mermaidSanitize';
import { createMermaidSvgImageUri } from './mermaidSvgImage';

const webStyle: React.CSSProperties = {
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    padding: 16,
    overflow: 'auto',
};

const WebDiv: React.ElementType<{
    style?: React.CSSProperties;
    dangerouslySetInnerHTML?: { __html: string };
}> = 'div';

export const MermaidRenderer = React.memo((props: {
    content: string;
}) => {
    const [renderState, setRenderState] = React.useState<Readonly<{
        content: string;
        status: 'error' | 'pending' | 'ready';
        svg: string | null;
    }>>(() => ({
        content: props.content,
        status: 'pending',
        svg: null,
    }));
    const currentRenderState = renderState.content === props.content
        ? renderState
        : { content: props.content, status: 'pending' as const, svg: null };

    const svg = currentRenderState.svg;
    const openFullScreen = React.useCallback(async () => {
        const uri = svg ? createMermaidSvgImageUri(svg) : null;
        if (!uri) return;
        const { AttachmentImagePreviewModal } = await import('@/components/sessions/attachments/preview/AttachmentImagePreviewModal');
        Modal.show({
            component: AttachmentImagePreviewModal,
            props: { images: [{ kind: 'direct', uri, title: t('markdown.diagram') }] },
        });
    }, [svg]);

    React.useEffect(() => {
        let isMounted = true;

        const renderMermaid = async () => {
            try {
                const mermaidModule = await import('mermaid');
                const mermaid = mermaidModule.default;
                mermaid.initialize({
                    startOnLoad: false,
                    theme: 'dark',
                });
                const { svg } = await mermaid.render(`mermaid-${Date.now()}`, props.content);
                if (isMounted) {
                    setRenderState({
                        content: props.content,
                        status: 'ready',
                        svg: sanitizeRenderedMermaidSvg(svg),
                    });
                }
            } catch {
                if (isMounted) {
                    setRenderState({
                        content: props.content,
                        status: 'error',
                        svg: null,
                    });
                }
            }
        };

        void renderMermaid();
        return () => {
            isMounted = false;
        };
    }, [props.content]);

    if (currentRenderState.status === 'error') {
        return (
            <View testID="mermaid-render-error" style={[style.container, style.errorContainer]}>
                <View style={style.errorContent}>
                    <Text style={style.errorText}>{t('markdown.mermaidRenderFailed')}</Text>
                    <View style={style.codeBlock}>
                        <Text testID="mermaid-error-source" style={style.codeText}>{props.content}</Text>
                    </View>
                </View>
            </View>
        );
    }

    if (currentRenderState.status !== 'ready' || !currentRenderState.svg) {
        return (
            <View style={[style.container, style.loadingContainer]}>
                <View style={style.loadingPlaceholder} />
            </View>
        );
    }

    return (
        <View style={style.container}>
            <View style={style.diagramWrapper}>
                <MermaidDiagramActions content={props.content} onOpenFullScreen={openFullScreen} />
                <WebDiv
                    style={webStyle}
                    dangerouslySetInnerHTML={{ __html: currentRenderState.svg }}
                />
            </View>
        </View>
    );
});

const style = StyleSheet.create((theme) => ({
    container: {
        marginVertical: 8,
        width: '100%',
    },
    diagramWrapper: {
        position: 'relative',
        width: '100%',
    },
    loadingContainer: {
        justifyContent: 'center',
        alignItems: 'center',
        height: 100,
    },
    loadingPlaceholder: {
        width: 200,
        height: 20,
        backgroundColor: theme.colors.border.default,
        borderRadius: 4,
    },
    errorContainer: {
        backgroundColor: theme.colors.surface.elevated,
        borderRadius: 8,
        padding: 16,
    },
    errorContent: {
        flexDirection: 'column',
        gap: 12,
    },
    errorText: {
        ...Typography.default('semiBold'),
        color: theme.colors.text.primary,
        fontSize: 16,
    },
    codeBlock: {
        backgroundColor: theme.colors.surface.inset,
        borderRadius: 4,
        padding: 12,
    },
    codeText: {
        ...Typography.mono(),
        color: theme.colors.text.primary,
        fontSize: 14,
        lineHeight: 20,
    },
}));
