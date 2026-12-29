// @vitest-environment jsdom

import React from 'react';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { installMarkdownCommonModuleMocks } from './markdownTestHelpers';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mermaidMocks = vi.hoisted(() => ({
    initialize: vi.fn(),
    render: vi.fn(),
}));
const modalMocks = vi.hoisted(() => ({ show: vi.fn(() => 'modal-id') }));

vi.mock('mermaid', () => ({
    default: mermaidMocks,
}));
vi.mock('@expo/vector-icons', async () => {
    const { createExpoVectorIconsMock } = await import('@/dev/testkit/mocks/icons');
    return createExpoVectorIconsMock();
});
vi.mock('@/components/ui/text/Text', async () => {
    const { createUiTextModuleMock } = await import('@/dev/testkit/mocks/uiText');
    return createUiTextModuleMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock();
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

installMarkdownCommonModuleMocks({
    modal: async () => {
        const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
        return createModalModuleMock({ spies: { show: modalMocks.show } }).module;
    },
});

describe('MermaidRenderer web boundary', () => {
    beforeEach(() => {
        mermaidMocks.initialize.mockClear();
        mermaidMocks.render.mockReset();
        modalMocks.show.mockClear();
    });

    it('opens the drawn diagram in the full-screen image viewer', async () => {
        mermaidMocks.render.mockResolvedValue({
            svg: '<svg id="m" width="100%" style="max-width: 800px;" viewBox="0 0 800 200"><foreignObject><div>one<br>two & three</div></foreignObject></svg>',
        });
        const { MermaidRenderer } = await import('./MermaidRenderer.web');
        const screen = await renderScreen(<MermaidRenderer content="graph TD; A-->B" />);
        try {
            await screen.pressByTestIdAsync('mermaid-fullscreen-button');
            const [config] = modalMocks.show.mock.calls[0] as unknown as [{ props: { images: { kind: string; uri: string }[] } }];
            const [image] = config.props.images;
            expect(image?.kind).toBe('direct');
            const svg = new DOMParser()
                .parseFromString(decodeURIComponent(image!.uri.split(',')[1]!), 'image/svg+xml')
                .documentElement;
            expect(svg.nodeName).toBe('svg');
            // An <img> needs a real size: a percentage would leave the viewer guessing the proportions.
            expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['800', '200']);
            expect(svg.textContent).toBe('onetwo & three');
        } finally {
            await screen.unmount();
        }
    });

    it('dynamically renders and sanitizes Mermaid SVG', async () => {
        mermaidMocks.render.mockResolvedValue({
            svg: '<svg onclick="evil()"><script>evil()</script><text>safe</text></svg>',
        });
        const { MermaidRenderer } = await import('./MermaidRenderer.web');
        const screen = await renderScreen(<MermaidRenderer content="graph TD; A-->B" />);
        try {
            const host = screen.find(node => typeof node.props.dangerouslySetInnerHTML?.__html === 'string');
            expect(host.props.dangerouslySetInnerHTML.__html).toBe('<svg><text>safe</text></svg>');
            expect(mermaidMocks.render).toHaveBeenCalledWith(expect.stringMatching(/^mermaid-/), 'graph TD; A-->B');
        } finally {
            await screen.unmount();
        }
    });

    it('commits the sanitized SVG only once the async render resolves', async () => {
        let resolveRender!: (value: { svg: string }) => void;
        mermaidMocks.render.mockImplementation(() => new Promise((resolve) => {
            resolveRender = resolve;
        }));
        const { MermaidRenderer } = await import('./MermaidRenderer.web');
        const screen = await renderScreen(<MermaidRenderer content="graph TD; A-->B" />);
        try {
            expect(
                screen.findAll(node => typeof node.props.dangerouslySetInnerHTML?.__html === 'string'),
            ).toHaveLength(0);

            await act(async () => {
                resolveRender({ svg: '<svg><text>settled</text></svg>' });
                await Promise.resolve();
            });

            expect(
                screen.find(node => typeof node.props.dangerouslySetInnerHTML?.__html === 'string')
                    .props.dangerouslySetInnerHTML.__html,
            ).toContain('settled');
        } finally {
            await screen.unmount();
        }
    });

    it('falls back to the source when Mermaid rendering fails', async () => {
        mermaidMocks.render.mockRejectedValue(new Error('invalid diagram'));
        const { MermaidRenderer } = await import('./MermaidRenderer.web');
        const screen = await renderScreen(<MermaidRenderer content="not a diagram" />);
        try {
            expect(screen.findByTestId('mermaid-render-error')).not.toBeNull();
            expect(screen.findByTestId('mermaid-error-source')?.props.children).toBe('not a diagram');
        } finally {
            await screen.unmount();
        }
    });
});
