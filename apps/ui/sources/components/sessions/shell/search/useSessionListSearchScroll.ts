import * as React from 'react';

type ScrollToOffset = (params: { offset: number; animated?: boolean }) => void;

/**
 * A query change that changes which sessions show restarts the list at the top. A keystroke that
 * leaves the same results showing, and results that change on their own (live updates, late memory
 * matches), keep the reader's place.
 */
export function useSessionListSearchScroll(params: Readonly<{
    query: string;
    /** Identifies the sessions the query shows; empty without a query. */
    resultsSignature: string;
    scrollToOffset: ScrollToOffset;
}>): void {
    const { resultsSignature, scrollToOffset } = params;
    const trimmedQuery = params.query.trim();
    const previousRef = React.useRef({ query: trimmedQuery, resultsSignature });

    React.useLayoutEffect(() => {
        const previous = previousRef.current;
        previousRef.current = { query: trimmedQuery, resultsSignature };
        if (trimmedQuery === previous.query || resultsSignature === previous.resultsSignature) return;
        scrollToOffset({ offset: 0, animated: false });
    }, [resultsSignature, scrollToOffset, trimmedQuery]);
}
