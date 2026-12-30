import * as React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { Icon } from '@/components/ui/icons/Icon';
import { useChromeSafeAreaInsets } from '@/components/ui/layout/useChromeSafeAreaInsets';
import { Modal, type CustomModalInjectedProps } from '@/modal';
import { t } from '@/text';
import { MermaidDiagramActions } from './MermaidDiagramActions';
import { MERMAID_WEBVIEW_BUNDLE_JS } from './mermaidWebViewBundle.generated';

const MAX_MERMAID_WEBVIEW_MESSAGE_BYTES = 1_024;
const MAX_MERMAID_WEBVIEW_HEIGHT_PX = 100_000;
/**
 * Runs once the page has loaded, then starts the drawing itself. "Before content loaded" is no
 * promise on Android: there the script is only sent when the page starts, and the page can win.
 */
const MERMAID_WEBVIEW_INJECTED_JAVASCRIPT = `${MERMAID_WEBVIEW_BUNDLE_JS}\nglobalThis.HAPPIER_DRAW_DIAGRAM();\ntrue;`;

type MermaidWebViewMessage =
    | Readonly<{ type: 'dimensions'; height: number }>
    | Readonly<{ type: 'error' }>;

export function parseMermaidWebViewMessage(raw: unknown): MermaidWebViewMessage | null {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_MERMAID_WEBVIEW_MESSAGE_BYTES) {
        return null;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.type === 'error') return { type: 'error' };
    if (
        record.type !== 'dimensions'
        || typeof record.height !== 'number'
        || !Number.isFinite(record.height)
        || record.height <= 0
        || record.height > MAX_MERMAID_WEBVIEW_HEIGHT_PX
    ) {
        return null;
    }
    return { type: 'dimensions', height: Math.ceil(record.height) };
}

export function shouldAllowMermaidWebViewNavigation(url: string): boolean {
    return url === 'about:blank';
}

const INLINE_VIEWPORT = 'width=device-width, initial-scale=1.0';
const ZOOMABLE_VIEWPORT = `${INLINE_VIEWPORT}, minimum-scale=1.0, maximum-scale=6.0, user-scalable=yes`;

/** Draws one diagram in a locked-down WebView. `zoomable` lets it be pinched and dragged. */
const MermaidDiagramWebView = React.memo(function MermaidDiagramWebView(props: Readonly<{
    content: string;
    zoomable?: boolean;
    onHeight?: (height: number) => void;
}>) {
    const { theme } = useUnistyles();

    // Never interpolate Mermaid source into HTML; treat it as data to prevent XSS.
    // Escape '<' so sequences like '</script>' cannot terminate the script tag.
    const mermaidContentLiteral = React.useMemo(
        () => JSON.stringify(props.content).replace(/</g, '\\u003c'),
        [props.content],
    );
    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="${props.zoomable ? ZOOMABLE_VIEWPORT : INLINE_VIEWPORT}">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; media-src 'none'; font-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'">
            <style>
                body {
                    margin: 0;
                    padding: 16px;
                    background-color: ${theme.colors.surface.elevated};
                }
                #mermaid-container {
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    width: 100%;
                    ${props.zoomable ? 'min-height: calc(100vh - 32px);' : ''}
                }
                #mermaid-container svg {
                    max-width: 100%;
                    height: auto;
                }
                .error {
                    color: #ff6b6b;
                    font-family: monospace;
                    white-space: pre-wrap;
                }
            </style>
        </head>
        <body>
            <div id="mermaid-container"></div>
            <script>
                globalThis.HAPPIER_DRAW_DIAGRAM = async function() {
                    globalThis.HAPPIER_DRAW_DIAGRAM = function() {};
                    const content = ${mermaidContentLiteral};
                    const container = document.getElementById('mermaid-container');

                    try {
                        const mermaid = globalThis.HAPPIER_MERMAID;
                        const removeNavigation = globalThis.HAPPIER_MERMAID_REMOVE_NAVIGATION;
                        if (!mermaid || typeof mermaid.initialize !== 'function' || typeof mermaid.render !== 'function') {
                            throw new Error('Bundled Mermaid runtime is unavailable');
                        }
                        if (typeof removeNavigation !== 'function') {
                            throw new Error('Bundled Mermaid output policy is unavailable');
                        }
                        mermaid.initialize({
                            startOnLoad: false,
                            theme: 'dark',
                            securityLevel: 'strict'
                        });

                        const { svg } = await mermaid.render('mermaid-diagram', content);
                        const template = document.createElement('template');
                        template.innerHTML = svg;
                        removeNavigation(template.content);
                        container.replaceChildren(template.content);

                        const height = Math.max(document.body.scrollHeight || 0, container.scrollHeight || 0);
                        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'dimensions', height: height }));
                        }
                    } catch (error) {
                        const raw = (error && error.message) ? String(error.message) : String(error);
                        const escaped = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        container.innerHTML = '<div class="error">Diagram error: ' + escaped + '</div>';
                        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
                            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error' }));
                        }
                    }
                };
            </script>
        </body>
        </html>
    `;

    return (
        <WebView
            source={{ html }}
            style={{ flex: 1 }}
            scrollEnabled={props.zoomable === true}
            setBuiltInZoomControls={props.zoomable === true}
            setDisplayZoomControls={false}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={(request) => shouldAllowMermaidWebViewNavigation(request.url)}
            injectedJavaScript={MERMAID_WEBVIEW_INJECTED_JAVASCRIPT}
            injectedJavaScriptForMainFrameOnly
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            mixedContentMode="never"
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            cacheEnabled={false}
            incognito
            domStorageEnabled={false}
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled={false}
            onMessage={(event) => {
                const data = parseMermaidWebViewMessage(event.nativeEvent.data);
                if (data?.type === 'dimensions') props.onHeight?.(data.height);
            }}
        />
    );
});

type MermaidFullScreenModalProps = CustomModalInjectedProps & Readonly<{ content: string }>;

const CLOSE_BUTTON_SIZE = Platform.OS === 'android' ? 48 : 44;

function MermaidFullScreenModal(props: MermaidFullScreenModalProps) {
    const { onClose, setChrome } = props;
    const insets = useChromeSafeAreaInsets();

    React.useLayoutEffect(() => {
        setChrome?.({ kind: 'fullScreen', title: t('markdown.diagram') });
    }, [setChrome]);

    return (
        <View style={style.fullScreen}>
            <MermaidDiagramWebView content={props.content} zoomable />
            <Pressable
                testID="mermaid-fullscreen-close"
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                onPress={onClose}
                style={({ pressed }) => [
                    style.closeButton,
                    { top: insets.top + 8, right: insets.right + 8 },
                    pressed ? style.closeButtonPressed : null,
                ]}
            >
                <Icon name="x" size={20} color={style.closeIcon.color} />
            </Pressable>
        </View>
    );
}

export const MermaidRenderer = React.memo((props: {
    content: string;
}) => {
    const [height, setHeight] = React.useState(200);
    const growToHeight = React.useCallback((next: number) => {
        setHeight((current) => Math.max(current, next));
    }, []);
    const openFullScreen = React.useCallback(() => {
        Modal.show({ component: MermaidFullScreenModal, props: { content: props.content } });
    }, [props.content]);

    return (
        <View style={style.container}>
            <View style={[style.innerContainer, { height }]}>
                <MermaidDiagramActions content={props.content} onOpenFullScreen={openFullScreen} />
                <MermaidDiagramWebView content={props.content} onHeight={growToHeight} />
            </View>
        </View>
    );
});

const style = StyleSheet.create((theme) => ({
    container: {
        marginVertical: 8,
        width: '100%',
    },
    innerContainer: {
        width: '100%',
        backgroundColor: theme.colors.surface.elevated,
        borderRadius: 8,
    },
    fullScreen: {
        flex: 1,
        alignSelf: 'stretch',
        backgroundColor: theme.colors.surface.elevated,
    },
    closeButton: {
        position: 'absolute',
        width: CLOSE_BUTTON_SIZE,
        height: CLOSE_BUTTON_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 999,
        backgroundColor: theme.colors.surface.inset,
    },
    closeButtonPressed: {
        opacity: 0.7,
    },
    closeIcon: {
        color: theme.colors.text.primary,
    },
}));
