import { invokeTauri, invokeTauriWithBytes } from '@/utils/platform/tauri';

const SAVE_ID_HEADER = 'x-happier-save-id';

export type DesktopFileSave = Readonly<{
    writeBytes: (bytes: Uint8Array) => Promise<void>;
    /** Puts the complete file in Downloads and returns its path. */
    finish: () => Promise<string>;
    /** Removes an unfinished file. Does nothing after `finish`. */
    abort: () => Promise<void>;
}>;

/** Writes a file to the computer's Downloads folder as it arrives, without holding it in memory. */
export async function beginDesktopFileSave(name: string): Promise<DesktopFileSave> {
    const saveId = await invokeTauri<string>('desktop_file_save_begin', { name });
    return {
        writeBytes: async (bytes) => {
            await invokeTauriWithBytes('desktop_file_save_write', bytes, { [SAVE_ID_HEADER]: saveId });
        },
        finish: async () => await invokeTauri<string>('desktop_file_save_finish', { saveId }),
        abort: async () => { await invokeTauri('desktop_file_save_abort', { saveId }); },
    };
}

export async function revealDesktopSavedFile(path: string): Promise<void> {
    await invokeTauri('desktop_file_save_reveal', { path });
}
