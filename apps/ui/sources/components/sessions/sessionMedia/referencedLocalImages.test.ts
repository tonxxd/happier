import { describe, expect, it } from 'vitest';

import { parseSessionMediaMessageMeta } from '@/sync/domains/sessionMedia/sessionMediaMessageMeta';

import { addReferencedLocalImages, readReferencedLocalImages } from './referencedLocalImages';

function paths(markdown: string, workspacePath: string | null = '/work/app'): string[] {
    return readReferencedLocalImages({ markdown, workspacePath, messageId: 'm1' }).map((image) => image.path);
}

describe('readReferencedLocalImages', () => {
    it.each([
        ['an embedded image', '![Front view](/shots/front.png)', '/shots/front.png'],
        ['an angle-bracketed link containing spaces', '[Front](</shots/front view.png>)', '/shots/front view.png'],
        ['a file URL', '[Front](file:///shots/front%20view.png)', '/shots/front view.png'],
        ['a workspace-relative link', '[Front](./renders/front.jpg)', 'renders/front.jpg'],
        ['an absolute path inside the workspace', '![x](/work/app/renders/front.webp)', 'renders/front.webp'],
        ['an inline-code absolute path', 'Saved to `/shots/front.png`.', '/shots/front.png'],
        ['an inline-code relative path', 'Saved to `renders/front.png`.', 'renders/front.png'],
        ['a bare absolute path ending a sentence', 'Saved to /shots/front.png.', '/shots/front.png'],
        ['a bare emphasized path', 'Saved to **/shots/front.png**', '/shots/front.png'],
        ['a Windows path', 'Saved to `C:\\shots\\front.png`', 'c:/shots/front.png'],
    ])('finds %s', (_name, markdown, expected) => {
        expect(paths(markdown)).toEqual([expected]);
    });

    it.each([
        ['remote images', '![x](https://example.com/a/front.png) https://example.com/b/c.png'],
        ['loopback URLs', '![x](http://localhost:3000/front.png)'],
        ['other schemes', '![x](data:image/png;base64,AAAA) s3://bucket/a/front.png'],
        // Opening a network share can send the user's Windows credentials to its host.
        ['network shares', '![x](//host/share/a.png) `\\\\host\\share\\a.png` [y](file://host/share/a.png)'],
        ['fenced code', '```sh\nopen /shots/front.png\n```'],
        ['commands, globs and templates in inline code', '`cp /a/x.png /b/y.png` `open a/x.png` `shots/*.png` `$OUT/x.png` `<dir>/x.png`'],
        ['file names without a location', 'I renamed `front.png`'],
        ['non-image files', '[log](/shots/front.txt) `/shots/run.mp4`'],
    ])('ignores %s', (_name, markdown) => {
        expect(paths(markdown)).toEqual([]);
    });

    it('lists each image once in message order, across table cells', () => {
        expect(paths([
            'See `/shots/a.png`.',
            '',
            '| Before | After |',
            '| --- | --- |',
            '| ![a](/shots/a.png) | [b](/shots/b.png) |',
        ].join('\n'))).toEqual(['/shots/a.png', '/shots/b.png']);
    });

    it('distinguishes embedded images from paths that are only mentioned', () => {
        const images = readReferencedLocalImages({
            markdown: '`/shots/a.png` ![Front view](/shots/a.png) `/shots/b.png`',
            workspacePath: null,
            messageId: 'm1',
        });
        expect(images.map((image) => [image.path, image.description, image.reference?.embedded])).toEqual([
            ['/shots/a.png', 'Front view', true],
            ['/shots/b.png', undefined, false],
        ]);
    });
});

describe('addReferencedLocalImages', () => {
    const media = parseSessionMediaMessageMeta({
        happierAttachments: {
            kind: 'attachments.v1',
            payload: { attachments: [{ name: 'a.png', path: '/shots/a.png', mimeType: 'image/png', sizeBytes: 3 }] },
        },
    });

    it('does not repeat an image already delivered as session media', () => {
        const references = readReferencedLocalImages({
            markdown: '`/shots/a.png` `/shots/b.png`', workspacePath: null, messageId: 'm1',
        });
        expect(addReferencedLocalImages(media, references).inlineImages.map((image) => image.path))
            .toEqual(['/shots/a.png', '/shots/b.png']);
    });

    it('keeps the same media object when nothing is added', () => {
        expect(addReferencedLocalImages(media, [])).toBe(media);
    });
});
