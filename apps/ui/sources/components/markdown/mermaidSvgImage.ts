/** Turns a sanitized Mermaid SVG into an image URI, so the shared image viewer can show it. */
export function createMermaidSvgImageUri(svg: string): string | null {
    const template = document.createElement('template');
    template.innerHTML = svg;
    const element = template.content.querySelector('svg');
    if (!element) return null;

    // Mermaid sizes the SVG as a percentage of the page; an image needs its real proportions.
    const [, , width, height] = (element.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    if (width && height && width > 0 && height > 0) {
        element.setAttribute('width', String(width));
        element.setAttribute('height', String(height));
        element.style.maxWidth = '';
    }
    // Labels are HTML inside the SVG, so `innerHTML` is not valid XML and would not load as an image.
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(element))}`;
}
