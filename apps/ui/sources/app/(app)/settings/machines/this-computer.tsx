import * as React from 'react';

import { ItemList } from '@/components/ui/lists/ItemList';
import { DesktopOnlySetupNotice } from '@/components/settings/machines/DesktopOnlySetupNotice';
import { MachineSetupFlowScreen } from '@/components/settings/machines/MachineSetupFlowScreen';
import { t } from '@/text';
import { isDesktopLocalSetupAvailable } from '@/setup/desktopLocalSetupAvailability';

export default function ThisComputerSetupRoute() {
    if (!isDesktopLocalSetupAvailable()) {
        return (
            <ItemList>
                <DesktopOnlySetupNotice
                    testID="settings.machineSetup.desktopOnlyRouteNotice"
                    groupTitle={t('settings.machineSetupCurrentMachineTitle')}
                    title={t('setupOnboarding.webDesktopOnlyTitle')}
                    subtitle={t('setupOnboarding.webDesktopOnlyBody')}
                />
            </ItemList>
        );
    }
    return <MachineSetupFlowScreen mode="localOnly" />;
}
