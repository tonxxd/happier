import { Modal } from '@/modal';
import { t } from '@/text';
import { revealDesktopSavedFile } from '@/utils/platform/desktopFileSave';

/** Says where the desktop app put a file, and offers to show it there. */
export async function announceDesktopSave(path: string): Promise<void> {
    const reveal = await Modal.confirm(t('files.downloadSavedTitle'), path.split(/[\\/]/).at(-1) ?? path, {
        confirmText: t('files.downloadShowInFolder'), cancelText: t('common.close'),
    });
    if (reveal) await revealDesktopSavedFile(path).catch(() => undefined);
}
