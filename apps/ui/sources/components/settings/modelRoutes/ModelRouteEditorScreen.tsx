import * as React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSharedValue } from 'react-native-reanimated';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import {
    DEFAULT_MODEL_ROUTE_CONTEXT_WINDOW,
    MODEL_ROUTE_TOKEN_ENV_KEY,
    MODEL_ROUTE_URL_ENV_KEY,
    type ModelRouteHarnessV1,
    type ModelRouteProviderV1,
} from '@happier-dev/protocol';

import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { DEFAULT_REORDER_ROW_HEIGHT, useListInlineReorder } from '@/components/ui/lists/useListInlineReorder';
import { SettingsActionFooter } from '@/components/ui/settingsSurface/SettingsActionFooter';
import {
    TREE_DROP_OVERLAY_KIND_NONE,
    TreeDropOverlay,
    type TreeDropOverlayKind,
    type TreeDropOverlaySharedValues,
} from '@/components/ui/treeDragDrop';
import { Modal } from '@/modal';
import { normalizeAcpCatalogSettingsV1 } from '@/sync/domains/acpCatalog/normalizeAcpCatalogSettingsV1';
import { readModelRoute, readModelRouteProviders, withModelRoute } from '@/sync/domains/modelRoutes/modelRouteProviders';
import { useAllMachines, useSetting, useSettingMutable } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { useActiveUnsavedChangesGuard } from '@/utils/navigation/useActiveUnsavedChangesGuard';
import { useUnsavedChangesBeforeRemoveGuard } from '@/utils/navigation/useUnsavedChangesBeforeRemoveGuard';
import { isMachineOnline } from '@/utils/sessions/machineUtils';
import { promptUnsavedChangesAlert } from '@/utils/ui/promptUnsavedChangesAlert';

import {
    createModelRouteProviderDraft,
    parseModelRouteProviderDraft,
    toModelRouteProviderDraft,
    type ModelRouteProviderDraft,
} from './modelRouteProviderDraft';
import { ModelRouteProviderRow } from './ModelRouteProviderRow';
import { ModelRouteRunWithGroup } from './ModelRouteRunWithGroup';

const styles = StyleSheet.create({
    // Anchors the drop line over the rows and keeps a lifted row from being cut off.
    rows: { position: 'relative', overflow: 'visible' },
});

function useDropLine(): TreeDropOverlaySharedValues {
    const overlayVisible = useSharedValue(0);
    const overlayKind = useSharedValue<TreeDropOverlayKind>(TREE_DROP_OVERLAY_KIND_NONE);
    const overlayTop = useSharedValue(0);
    const overlayHeight = useSharedValue(0);
    const overlayLeft = useSharedValue(0);
    const overlayRight = useSharedValue(0);
    const overlayDepth = useSharedValue(0);
    return React.useMemo(
        () => ({ overlayVisible, overlayKind, overlayTop, overlayHeight, overlayLeft, overlayRight, overlayDepth }),
        [overlayDepth, overlayHeight, overlayKind, overlayLeft, overlayRight, overlayTop, overlayVisible],
    );
}

function askAboutUnsavedChanges() {
    return promptUnsavedChangesAlert(
        (title, message, buttons) => Modal.alert(title, message, buttons),
        {
            title: t('common.discardChanges'),
            message: t('common.unsavedChangesWarning'),
            discardText: t('common.discard'),
            saveText: t('common.save'),
            keepEditingText: t('common.keepEditing'),
        },
    );
}

/** The providers behind one custom agent's model: order, details and a test for each. */
export const ModelRouteEditorScreen = React.memo(function ModelRouteEditorScreen() {
    const { theme } = useUnistyles();
    const router = useRouter();
    const navigation = useNavigation();
    const { backendId = '' } = useLocalSearchParams<{ backendId?: string }>();
    const catalog = useSetting('acpCatalogSettingsV1');
    const [modelRoutes, setModelRoutes] = useSettingMutable('modelRoutesV1');
    const allMachines = useAllMachines();
    const machines = React.useMemo(() => allMachines.filter((machine) => isMachineOnline(machine)), [allMachines]);
    const agent = React.useMemo(
        () => normalizeAcpCatalogSettingsV1(catalog).backends.find((backend) => backend.id === backendId) ?? null,
        [backendId, catalog],
    );

    // Until something is edited, the screen follows changes made on other devices.
    const [edited, setEdited] = React.useState<readonly ModelRouteProviderDraft[] | null>(null);
    const saved = React.useMemo(
        () => readModelRouteProviders(modelRoutes, backendId).map(toModelRouteProviderDraft),
        [backendId, modelRoutes],
    );
    const drafts = edited ?? saved;
    const route = readModelRoute(modelRoutes, backendId);
    const [editedHarness, setEditedHarness] = React.useState<ModelRouteHarnessV1 | null>(null);
    const [editedContext, setEditedContext] = React.useState<string | null>(null);
    const harness = editedHarness ?? route?.harness ?? 'agent';
    const contextText = editedContext ?? String(route?.contextWindow ?? DEFAULT_MODEL_ROUTE_CONTEXT_WINDOW);
    const isDirty = edited !== null || editedHarness !== null || editedContext !== null;
    const [expandedId, setExpandedId] = React.useState<string | null>(null);

    const overlayShared = useDropLine();
    const reorder = useListInlineReorder({
        items: drafts,
        enabled: drafts.length > 1,
        overlayShared,
        fallbackRowHeight: DEFAULT_REORDER_ROW_HEIGHT,
        onCommitOrder: (orderedIds) => {
            setEdited([...drafts].sort((a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id)));
        },
    });
    const rows = reorder.frozenItems.map((item) => drafts.find((draft) => draft.id === item.id) ?? item);

    const handleMove = (index: number, direction: -1 | 1) => {
        const next = [...drafts];
        const [moved] = next.splice(index, 1);
        if (!moved) return;
        next.splice(index + direction, 0, moved);
        setEdited(next);
    };

    const handleAdd = () => {
        const draft = createModelRouteProviderDraft();
        setEdited([...drafts, draft]);
        setExpandedId(draft.id);
    };

    /** Saves every provider, or opens the first one that is not complete. */
    const save = (): boolean => {
        const providers: ModelRouteProviderV1[] = [];
        for (const draft of drafts) {
            const provider = parseModelRouteProviderDraft(draft);
            if (!provider) {
                setExpandedId(draft.id);
                Modal.alert(t('common.error'), t('settingsModelRoutes.invalid'));
                return false;
            }
            providers.push(provider);
        }
        const contextWindow = Number(contextText.trim());
        if (editedContext !== null && !(Number.isSafeInteger(contextWindow) && contextWindow > 0)) {
            Modal.alert(t('common.error'), t('settingsModelRoutes.contextInvalid'));
            return false;
        }
        setModelRoutes(withModelRoute(modelRoutes, {
            ...route,
            backendId,
            providers,
            ...(editedHarness ? { harness: editedHarness } : {}),
            ...(editedContext !== null ? { contextWindow } : {}),
        }));
        return true;
    };

    const isDirtyRef = React.useRef(false);
    isDirtyRef.current = isDirty;
    const leavingRef = React.useRef(false);
    const leave = (action?: unknown) => {
        leavingRef.current = true;
        if (action) navigation.dispatch(action as Parameters<typeof navigation.dispatch>[0]);
        else router.back();
    };
    useUnsavedChangesBeforeRemoveGuard({
        navigation,
        ignoreRef: leavingRef,
        isDirtyRef,
        requestDecision: askAboutUnsavedChanges,
        onSave: save,
        onContinue: leave,
        tag: 'ModelRouteEditorScreen.beforeRemove',
    });
    const saveRef = React.useRef(save);
    saveRef.current = save;
    useActiveUnsavedChangesGuard({
        navigation,
        guard: React.useMemo(() => ({
            isDirtyRef,
            ignoreRef: leavingRef,
            requestDecision: askAboutUnsavedChanges,
            onDiscard: () => {
                setEdited(null);
                setEditedHarness(null);
                setEditedContext(null);
            },
            onSave: () => saveRef.current(),
            tag: 'ModelRouteEditorScreen.shellGuard',
        }), []),
    });

    if (!agent) {
        return (
            <ItemList>
                <ItemGroup>
                    <Item testID="settings.modelRoute.missing" title={t('settingsModelRoutes.missingAgent')} mode="info" />
                </ItemGroup>
            </ItemList>
        );
    }

    return (
        <>
            <ItemList keyboardShouldPersistTaps="handled">
                <ItemGroup title={agent.title || agent.name} footer={t('settingsModelRoutes.providersFooter')}>
                    {rows.length > 0 ? (
                        <View style={styles.rows}>
                            {rows.map((draft, index) => (
                                <ModelRouteProviderRow
                                    key={draft.id}
                                    draft={draft}
                                    index={index}
                                    count={rows.length}
                                    expanded={expandedId === draft.id}
                                    machines={machines}
                                    reorder={reorder}
                                    onExpandedChange={(expanded) => setExpandedId(expanded ? draft.id : null)}
                                    onChange={(next) => setEdited(drafts.map((entry) => (entry.id === next.id ? next : entry)))}
                                    onMove={(direction) => handleMove(index, direction)}
                                    onRemove={() => setEdited(drafts.filter((entry) => entry.id !== draft.id))}
                                />
                            ))}
                            <TreeDropOverlay shared={overlayShared} indentPx={0} testID="settings.modelRoute.dropLine" />
                        </View>
                    ) : null}
                    <Item
                        testID="settings.modelRoute.add"
                        title={t('settingsModelRoutes.addProvider')}
                        icon={<Icon name="plus-circle" size={29} color={theme.colors.state.success.foreground} />}
                        showChevron={false}
                        onPress={handleAdd}
                    />
                </ItemGroup>
                {drafts.length > 0 ? (
                    <ModelRouteRunWithGroup
                        ownProgram={agent.description || agent.title || agent.name}
                        harness={harness}
                        contextText={contextText}
                        onHarnessChange={setEditedHarness}
                        onContextChange={setEditedContext}
                    />
                ) : null}
                <ItemGroup
                    title={t('settingsModelRoutes.agentSetupTitle')}
                    footer={t('settingsModelRoutes.agentSetupFooter', { url: MODEL_ROUTE_URL_ENV_KEY, token: MODEL_ROUTE_TOKEN_ENV_KEY })}
                >
                    <Item
                        testID="settings.modelRoute.agent"
                        title={t('settings.acpCatalogBackendEditorTitle')}
                        subtitle={agent.command}
                        onPress={() => router.push(`/settings/acp-backend?backendId=${encodeURIComponent(agent.id)}`)}
                    />
                </ItemGroup>
            </ItemList>
            <SettingsActionFooter
                reserveBottomChromeInset
                primaryLabel={t('common.save')}
                primaryDisabled={!isDirty}
                onPrimaryPress={() => { if (save()) leave(); }}
                primaryTestID="settings.modelRoute.save"
            />
        </>
    );
});
