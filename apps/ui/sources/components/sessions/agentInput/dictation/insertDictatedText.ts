import type { TextInputState } from '@/components/ui/forms/MultiTextInput';

import { insertTextAtSelection } from '../insertTextAtSelection';

/** Puts a transcript at the cursor, separated by single spaces from the words around it. */
export function insertDictatedText(state: TextInputState, transcript: string): TextInputState {
    const before = state.text.slice(0, state.selection.start);
    const after = state.text.slice(state.selection.end);
    const leading = before && !/\s$/.test(before) ? ' ' : '';
    const trailing = after && !/^[\s.,!?;:)]/.test(after) ? ' ' : '';
    return insertTextAtSelection({
        text: state.text,
        selection: state.selection,
        insertedText: `${leading}${transcript.trim()}${trailing}`,
    });
}
