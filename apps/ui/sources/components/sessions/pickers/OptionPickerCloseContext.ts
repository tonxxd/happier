import * as React from 'react';

/**
 * Closes the panel an option picker is shown in, once a choice has been made. The panel provides it,
 * so every list inside closes the same way; a picker that stands on its own has nothing to close.
 */
export const OptionPickerCloseContext = React.createContext<(() => void) | null>(null);
