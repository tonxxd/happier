import * as React from 'react';

import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { VoiceLocalSttSchema, type VoiceLocalSttSettings } from '@/sync/domains/settings/voiceLocalSttSettings';
import type { VoiceSettings } from '@/sync/domains/settings/voiceSettings';
import { useSetting } from '@/sync/store/hooks';
import { t } from '@/text';
import { resolveLocalVoiceAdapterSettings } from '@/voice/local/localVoiceSettings';
import { openaiCompatSttProviderSpec } from '@/voice/settings/panels/localStt/providers/openaiCompat/openaiCompatSttProvider';

/** Accepted by OpenAI and by Codex proxies, which do not serve the older whisper-1. */
const DICTATION_MODEL = 'gpt-4o-transcribe';

/**
 * The speech-to-text server behind the composer's microphone. It is the same server the local voice
 * modes can use, so this never changes which recognizer those modes run on.
 */
export function DictationSection(props: Readonly<{
  voice: VoiceSettings;
  setVoice: (next: VoiceSettings) => void;
  popoverBoundaryRef?: React.RefObject<any> | null;
}>) {
  const { voice } = props;
  const secrets = useSetting('secrets');
  const [secretMenuOpen, setSecretMenuOpen] = React.useState(false);
  const { adapterId } = resolveLocalVoiceAdapterSettings({ voice });
  const adapter = voice.adapters[adapterId];
  const stt = VoiceLocalSttSchema.parse(adapter.stt ?? {});

  const setOpenAiCompat = (openaiCompat: VoiceLocalSttSettings['openaiCompat']) => {
    const firstSetup = !stt.openaiCompat.baseUrl && Boolean(openaiCompat.baseUrl);
    props.setVoice({
      ...voice,
      adapters: {
        ...voice.adapters,
        [adapterId]: {
          ...adapter,
          stt: { ...stt, openaiCompat: firstSetup ? { ...openaiCompat, model: DICTATION_MODEL } : openaiCompat },
        },
      },
    });
  };

  return (
    <ItemGroup title={t('settingsVoice.dictation.title')} footer={t('settingsVoice.dictation.footer')}>
      <openaiCompatSttProviderSpec.Settings
        cfgStt={stt}
        setStt={(next: VoiceLocalSttSettings) => setOpenAiCompat(next.openaiCompat)}
      />
      {secrets.length > 0 ? (
        <DropdownMenu
          open={secretMenuOpen}
          onOpenChange={setSecretMenuOpen}
          variant="selectable"
          search={false}
          selectedId=""
          showCategoryTitles={false}
          matchTriggerWidth={true}
          connectToTrigger={true}
          rowKind="item"
          popoverBoundaryRef={props.popoverBoundaryRef}
          itemTrigger={{ title: t('settingsVoice.dictation.useSavedSecret'), showSelectedSubtitle: false }}
          items={secrets.map((secret) => ({ id: secret.id, title: secret.name }))}
          onSelect={(id) => {
            const secret = secrets.find((candidate) => candidate.id === id);
            if (secret) setOpenAiCompat({ ...stt.openaiCompat, apiKey: secret.encryptedValue });
            setSecretMenuOpen(false);
          }}
        />
      ) : null}
    </ItemGroup>
  );
}
