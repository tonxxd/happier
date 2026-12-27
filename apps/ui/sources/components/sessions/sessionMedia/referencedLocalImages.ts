import { SESSION_MEDIA_MESSAGE_MAX_ENTRIES_V1 } from '@happier-dev/protocol';

import { parseMarkdownSyntax } from '@/components/markdown/markdownSyntax';
import { containsKnownImageExtension, isKnownImagePath } from '@/scm/utils/filePresentation';
import type {
    ParsedSessionMediaMessageMeta,
    SessionMediaInlineImageSummary,
} from '@/sync/domains/sessionMedia/sessionMediaMessageMeta';
import { resolveWorkspaceFileReference } from '@/utils/workspaceFileReferences/resolveWorkspaceFileReference';

const NO_IMAGES: readonly SessionMediaInlineImageSummary[] = Object.freeze([]);

// Markdown whose text is code, markup or a URL rather than prose that names a file.
const NON_PROSE_NODES = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'HTMLTag', 'CommentBlock', 'Comment', 'LinkReference', 'Autolink', 'URL']);

const BARE_ABSOLUTE_PATH = /(?:^|[\s(["'*_])((?:file:\/\/)?(?:\/|[A-Za-z]:[\\/])[^\s<>`"'|]+)/g;
const TRAILING_PROSE_PUNCTUATION = /[.,;:!?)\]}*_]+$/;
const COMMAND_OR_TEMPLATE_SYNTAX = /[*?<>{}$|"`]/;

function resolveLocalImagePath(target: string, workspacePath: string | null | undefined): string | null {
    // Only files on the session's machine: the shared resolver also maps loopback URLs to paths.
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^file:/i.test(target)) return null;
    const filePath = resolveWorkspaceFileReference({ url: target, workspacePath })?.filePath;
    // Reading a network share contacts its host, which must never happen without a press.
    if (!filePath || filePath.startsWith('//') || !isKnownImagePath(filePath)) return null;
    return filePath;
}

function isPathLikeInlineCode(code: string): boolean {
    if (COMMAND_OR_TEMPLATE_SYNTAX.test(code)) return false;
    if (/^(?:file:\/\/|\/|[A-Za-z]:[\\/])/i.test(code)) return true;
    return /[\\/]/.test(code) && !/\s/.test(code);
}

/**
 * Images on the session's machine that an agent message embeds, links to or names by path.
 * The transcript renders them through the session media owner, so they keep its daemon-side
 * access checks and size limits; Markdown destinations still never reach an image renderer.
 */
export function readReferencedLocalImages(params: Readonly<{
    markdown: string;
    workspacePath: string | null | undefined;
    messageId: string;
}>): readonly SessionMediaInlineImageSummary[] {
    const { markdown, workspacePath, messageId } = params;
    if (!containsKnownImageExtension(markdown)) return NO_IMAGES;

    const found: Array<Readonly<{ from: number; path: string; embedded: boolean; description?: string }>> = [];
    const prose: string[] = [];
    let proseCursor = 0;
    const consume = (from: number, to: number) => {
        prose.push(markdown.slice(proseCursor, from), ' '.repeat(to - from));
        proseCursor = to;
    };

    parseMarkdownSyntax(markdown).iterate({
        enter(node) {
            if (node.name === 'Image' || node.name === 'Link') {
                const url = node.node.getChild('URL');
                if (!url) return;
                const [labelStart, labelEnd] = node.node.getChildren('LinkMark');
                const label = labelStart && labelEnd ? markdown.slice(labelStart.to, labelEnd.from).trim() : '';
                const path = resolveLocalImagePath(markdown.slice(url.from, url.to).replace(/^<(.*)>$/, '$1'), workspacePath);
                if (path) {
                    found.push({ from: node.from, path, embedded: node.name === 'Image', ...(label ? { description: label } : {}) });
                }
                consume(node.from, node.to);
                return false;
            }
            if (node.name === 'InlineCode') {
                const code = markdown.slice(node.from, node.to).replace(/^`+|`+$/g, '').trim();
                const path = isPathLikeInlineCode(code) ? resolveLocalImagePath(code, workspacePath) : null;
                if (path) found.push({ from: node.from, path, embedded: false });
                consume(node.from, node.to);
                return false;
            }
            if (NON_PROSE_NODES.has(node.name)) {
                consume(node.from, node.to);
                return false;
            }
        },
    });

    prose.push(markdown.slice(proseCursor));
    for (const match of prose.join('').matchAll(BARE_ABSOLUTE_PATH)) {
        const path = resolveLocalImagePath(match[1].replace(TRAILING_PROSE_PUNCTUATION, ''), workspacePath);
        if (path) found.push({ from: match.index, path, embedded: false });
    }

    const imagesByPath = new Map<string, SessionMediaInlineImageSummary>();
    for (const reference of found.sort((left, right) => left.from - right.from)) {
        const previous = imagesByPath.get(reference.path);
        const description = previous?.description ?? reference.description;
        imagesByPath.set(reference.path, {
            name: reference.path.split('/').at(-1) ?? reference.path,
            path: reference.path,
            ...(description ? { description } : {}),
            role: 'output',
            reference: {
                cacheKey: `message:${messageId}`,
                embedded: reference.embedded || previous?.reference?.embedded === true,
            },
        });
    }
    return imagesByPath.size > 0
        ? [...imagesByPath.values()].slice(0, SESSION_MEDIA_MESSAGE_MAX_ENTRIES_V1)
        : NO_IMAGES;
}

export function addReferencedLocalImages(
    media: ParsedSessionMediaMessageMeta,
    images: readonly SessionMediaInlineImageSummary[],
): ParsedSessionMediaMessageMeta {
    const delivered = new Set(media.inlineImages.map((image) => image.path));
    const added = images.filter((image) => !delivered.has(image.path));
    return added.length > 0 ? { ...media, inlineImages: [...media.inlineImages, ...added] } : media;
}
