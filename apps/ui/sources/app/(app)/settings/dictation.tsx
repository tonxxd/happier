import * as React from 'react';
import { View } from 'react-native';

import { ItemList } from '@/components/ui/lists/ItemList';
import { DictationSection } from '@/voice/settings/panels/DictationSection';
import { useVoiceSettingsMutable } from '@/voice/settings/useVoiceSettingsMutable';

export default function DictationSettingsScreen() {
  const [voice, setVoice] = useVoiceSettingsMutable();
  const popoverBoundaryRef = React.useRef<View>(null);

  return (
    <View style={{ flex: 1 }} ref={popoverBoundaryRef}>
      <ItemList>
        <DictationSection voice={voice} setVoice={setVoice} popoverBoundaryRef={popoverBoundaryRef} />
      </ItemList>
    </View>
  );
}
