import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { voiceSettingsDefaults, type VoiceSettings } from '@/sync/domains/settings/voiceSettings';

import { installVoiceSettingsPanelCommonModuleMocks } from './voiceSettingsPanelTestHelpers';

const boundary = vi.hoisted(() => ({
  prompt: vi.fn(),
  secret: { id: 'proxy', name: 'Proxy key', encryptedValue: { _isSecretValue: true, encryptedValue: { t: 'enc-v1', c: 'x' } } },
}));

installVoiceSettingsPanelCommonModuleMocks({
  modal: async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { prompt: boundary.prompt } }).module;
  },
});
vi.mock('@/sync/store/hooks', () => ({ useSetting: () => [boundary.secret] }));
vi.mock('@/components/ui/forms/dropdown/DropdownMenu', () => ({
  DropdownMenu: (props: any) => React.createElement('DropdownMenu', props),
}));
vi.mock('@/components/ui/lists/Item', () => ({ Item: (props: any) => React.createElement('Item', props) }));
vi.mock('@/components/ui/lists/ItemGroup', () => ({
  ItemGroup: (props: any) => React.createElement('ItemGroup', props, props.children),
}));

describe('DictationSection', () => {
  it('sets up a server with a saved key without changing the voice mode or its recognizer', async () => {
    const { DictationSection } = await import('./DictationSection');
    let voice: VoiceSettings = voiceSettingsDefaults;
    function Host() {
      const [value, setValue] = React.useState(voice);
      voice = value;
      return <DictationSection voice={value} setVoice={setValue} />;
    }
    const screen = await renderScreen(<Host />);
    boundary.prompt.mockResolvedValue(' https://speech.example ');

    await act(async () => { screen.findByProps({ title: 'settingsVoice.local.sttBaseUrl' }).props.onPress(); });
    await act(async () => { screen.findByType('DropdownMenu' as any).props.onSelect('proxy'); });

    expect(voice.adapters.local_conversation.stt.openaiCompat).toEqual({
      baseUrl: 'https://speech.example',
      apiKey: boundary.secret.encryptedValue,
      model: 'gpt-4o-transcribe',
    });
    expect(voice.providerId).toBe(voiceSettingsDefaults.providerId);
    expect(voice.adapters.local_conversation.stt.provider).toBe(voiceSettingsDefaults.adapters.local_conversation.stt.provider);
  });

  it('opens the server address prompt with the saved address, so confirming it unchanged keeps it', async () => {
    const { DictationSection } = await import('./DictationSection');
    const { stt } = voiceSettingsDefaults.adapters.local_conversation;
    let voice: VoiceSettings = {
      ...voiceSettingsDefaults,
      adapters: {
        ...voiceSettingsDefaults.adapters,
        local_conversation: {
          ...voiceSettingsDefaults.adapters.local_conversation,
          stt: { ...stt, openaiCompat: { ...stt.openaiCompat, baseUrl: 'https://speech.example' } },
        },
      },
    };
    function Host() {
      const [value, setValue] = React.useState(voice);
      voice = value;
      return <DictationSection voice={value} setVoice={setValue} />;
    }
    const screen = await renderScreen(<Host />);
    boundary.prompt.mockImplementation(async (_title: string, _message: string, options?: { defaultValue?: string }) => options?.defaultValue ?? '');

    await act(async () => { screen.findByProps({ title: 'settingsVoice.local.sttBaseUrl' }).props.onPress(); });

    expect(voice.adapters.local_conversation.stt.openaiCompat.baseUrl).toBe('https://speech.example');
  });
});
