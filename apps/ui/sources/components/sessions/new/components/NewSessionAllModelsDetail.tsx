import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import type { ConnectedServiceBindingsV1 } from '@happier-dev/protocol';
import { getAgentCore } from '@/agents/catalog/catalog';
import { AgentIcon } from '@/agents/registry/AgentIcon';
import { getAgentPickerIconScale } from '@/agents/registry/registryUi';
import { mergeOptionPickerProbes } from '@/components/sessions/pickers/mergeOptionPickerProbes';
import {
    OptionPickerOverlay,
    type OptionPickerOption,
    type OptionPickerProbeState,
} from '@/components/sessions/pickers/OptionPickerOverlay';
import { useNewSessionPreflightModelsState } from '@/components/sessions/new/hooks/screenModel/useNewSessionPreflightModelsState';
import { resolveNewSessionCapabilityProbeContext } from '@/components/sessions/new/modules/newSessionCapabilityProbeContext';
import { sanitizeNewSessionConfigOverridesForModelSelection } from '@/components/sessions/new/modules/newSessionConfigOptionOverrideSanitization';
import type { NewSessionModelRoute } from '@/components/sessions/new/modules/newSessionModelRoutes';
import { resolveListedModelOptions, type ModelOption } from '@/sync/domains/models/modelOptions';
import { computeSessionConfigOptionControlsForProvider } from '@/sync/domains/sessionControl/configOptionsControl';
import type { Settings } from '@/sync/domains/settings/settings';
import { t } from '@/text';

const DEFAULT_MODEL_ID = 'default';
const OPTION_VALUE_SEPARATOR = '\x1f';

type RouteModels = Readonly<{
    models: readonly ModelOption[];
    probe: OptionPickerProbeState | null;
}>;

export type NewSessionAllModelsDetailProps = Readonly<{
    routes: readonly NewSessionModelRoute[];
    selectedBackendTargetKey: string;
    selectedProfileId: string | null;
    selectedModelId: string;
    selectedConfigOverrides: Readonly<Record<string, string>>;
    selectedMachineId: string | null;
    otherMachineIds?: readonly string[];
    capabilityServerId: string;
    cwd: string | null;
    settings: Settings;
    connectedServicesByRouteKey: Readonly<Record<string, ConnectedServiceBindingsV1 | null>>;
    refreshProbe: OptionPickerProbeState | null;
    onSelectModel: (
        route: NewSessionModelRoute,
        modelId: string,
        configOverrides: Readonly<Record<string, string>>,
    ) => void;
}>;

function buildOptionValue(route: NewSessionModelRoute, modelId: string): string {
    return `${route.key}${OPTION_VALUE_SEPARATOR}${modelId}`;
}

function resolveProviderId(route: NewSessionModelRoute): string {
    return route.entry.target.kind === 'configuredAcpBackend'
        ? route.entry.target.backendId
        : route.entry.target.agentId;
}

const NO_MACHINE_IDS: readonly string[] = [];
const SLOW_MODELS_READ_MS = 2_000;

/**
 * Each route probes its own models, because the same engine lists different ones per profile.
 * Those models belong to the account, not the computer, so when the selected computer cannot read
 * them (the engine or the profile's files are missing there) or takes long, the next online one is
 * asked. The selected computer's own answer replaces that one when it arrives.
 */
function RouteModelsCollector(props: Readonly<{
    route: NewSessionModelRoute;
    selectedMachineId: string | null;
    otherMachineIds: readonly string[];
    capabilityServerId: string;
    cwd: string | null;
    settings: Settings;
    connectedServices: ConnectedServiceBindingsV1 | null;
    onModels: (routeKey: string, value: RouteModels) => void;
}>) {
    const { route, onModels, otherMachineIds } = props;
    const probeContext = React.useMemo(() => resolveNewSessionCapabilityProbeContext({
        backendTarget: route.entry.target,
        settings: props.settings,
    }), [props.settings, route.entry.target]);
    const { modelOptions, preflightModels, probe } = useNewSessionPreflightModelsState({
        backendTarget: route.entry.target,
        selectedMachineId: props.selectedMachineId,
        capabilityServerId: props.capabilityServerId,
        cwd: props.cwd,
        profileId: route.profileId,
        probeContext,
        connectedServices: props.connectedServices,
    });

    // A failed read still carries the engine's generic list, but no time of a successful read.
    const neverRead = probe.error && probe.refreshedAt === null;
    const answered = preflightModels !== null && !neverRead;
    const [slow, setSlow] = React.useState(false);
    React.useEffect(() => {
        if (answered) return;
        const timer = setTimeout(() => setSlow(true), SLOW_MODELS_READ_MS);
        return () => { clearTimeout(timer); setSlow(false); };
    }, [answered, props.selectedMachineId]);
    const asksNextMachine = !answered && (neverRead || slow) && otherMachineIds.length > 0;

    // Without a probed list, `modelOptions` is the engine's generic catalog. Under a profile that
    // would advertise another account's models, so nothing is listed until the probe answers and
    // only the engine default is offered when it fails.
    const models = React.useMemo(() => (
        route.profileId !== null
        && (preflightModels === null || neverRead)
        && getAgentCore(route.entry.providerAgentId).model.dynamicProbe !== 'static-only'
            ? (probe.error ? modelOptions.filter((option) => option.value === DEFAULT_MODEL_ID) : [])
            : resolveListedModelOptions(modelOptions)
    ), [modelOptions, neverRead, preflightModels, probe.error, route]);

    React.useEffect(() => {
        if (!asksNextMachine) onModels(route.key, { models, probe });
    }, [asksNextMachine, models, onModels, probe, route.key]);

    return asksNextMachine ? (
        <RouteModelsCollector
            {...props}
            selectedMachineId={otherMachineIds[0]!}
            otherMachineIds={otherMachineIds.slice(1)}
            // A folder on the selected computer means nothing on another one.
            cwd={null}
        />
    ) : null;
}

export function NewSessionAllModelsDetail(props: NewSessionAllModelsDetailProps) {
    const [modelsByRouteKey, setModelsByRouteKey] = React.useState<ReadonlyMap<string, RouteModels>>(() => new Map());
    const handleModels = React.useCallback((routeKey: string, value: RouteModels) => {
        setModelsByRouteKey((current) => {
            const existing = current.get(routeKey);
            if (existing?.models === value.models && existing.probe === value.probe) return current;
            return new Map(current).set(routeKey, value);
        });
    }, []);

    const choiceByValue = React.useMemo(() => new Map(props.routes.flatMap((route) => (
        (modelsByRouteKey.get(route.key)?.models ?? []).map((model) => (
            [buildOptionValue(route, model.value), { route, model }] as const
        ))
    ))), [modelsByRouteKey, props.routes]);
    const options = React.useMemo(() => [...choiceByValue].map(([value, { route, model }]): OptionPickerOption => ({
        value,
        label: model.label,
        description: route.description,
        icon: (
            <AgentIcon
                agentId={route.entry.iconAgentId}
                customAgentName={route.entry.title}
                size={20}
                style={{ transform: [{ scale: getAgentPickerIconScale(route.entry.iconAgentId) }] }}
            />
        ),
    })), [choiceByValue]);
    const probe = React.useMemo(() => mergeOptionPickerProbes([
        props.refreshProbe,
        ...props.routes.map((route) => modelsByRouteKey.get(route.key)?.probe ?? null),
    ]), [modelsByRouteKey, props.refreshProbe, props.routes]);

    const selectedRoute = props.routes.find((route) => (
        route.entry.targetKey === props.selectedBackendTargetKey && route.profileId === props.selectedProfileId
    )) ?? null;
    const selectedValue = selectedRoute ? buildOptionValue(selectedRoute, props.selectedModelId) : '';
    const selectedChoice = choiceByValue.get(selectedValue) ?? null;
    const selectedOptionControls = React.useMemo(() => {
        if (!selectedChoice?.model.modelOptions?.length) return undefined;
        return computeSessionConfigOptionControlsForProvider({
            providerId: resolveProviderId(selectedChoice.route),
            configOptions: selectedChoice.model.modelOptions,
            overrides: Object.fromEntries(
                Object.entries(props.selectedConfigOverrides).map(([optionId, value]) => [optionId, { value }]),
            ),
        }) ?? undefined;
    }, [props.selectedConfigOverrides, selectedChoice]);

    return (
        <View style={styles.container}>
            {props.routes.map((route) => (
                <RouteModelsCollector
                    key={route.key}
                    route={route}
                    selectedMachineId={props.selectedMachineId}
                    otherMachineIds={props.otherMachineIds ?? NO_MACHINE_IDS}
                    capabilityServerId={props.capabilityServerId}
                    cwd={props.cwd}
                    settings={props.settings}
                    connectedServices={props.connectedServicesByRouteKey[route.key] ?? null}
                    onModels={handleModels}
                />
            ))}
            <OptionPickerOverlay
                title={t('agentInput.model.title')}
                options={options}
                selectedValue={selectedValue}
                emptyText={t('agentInput.model.configureInCli')}
                canEnterCustomValue={false}
                optionTestIDPrefix="new-session-model-option"
                refreshTestID="new-session-models-refresh"
                probe={probe ?? undefined}
                selectedOptionControls={selectedOptionControls}
                onSelectOptionControlValue={(configId, valueId) => {
                    if (!selectedChoice) return;
                    props.onSelectModel(selectedChoice.route, selectedChoice.model.value, {
                        ...props.selectedConfigOverrides,
                        [configId]: valueId,
                    });
                }}
                onSelect={(value) => {
                    const choice = choiceByValue.get(value);
                    if (!choice) return;
                    props.onSelectModel(choice.route, choice.model.value, sanitizeNewSessionConfigOverridesForModelSelection({
                        providerId: resolveProviderId(choice.route),
                        configOptions: null,
                        modelOptions: modelsByRouteKey.get(choice.route.key)?.models ?? [],
                        selectedModelId: choice.model.value,
                        selectedConfigOverrides: props.selectedConfigOverrides,
                    }));
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create(() => ({
    container: {
        flexShrink: 1,
        minHeight: 0,
    },
}));
