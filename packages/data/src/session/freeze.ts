import { WRITES_FROZEN_MESSAGE } from './check-in';

// Whether this device may change anything just now. The watch (watch.ts) sets it from what the server says, and each
// data layer asks it in the one place all its writes go through.

let paused = false;

/** A change was refused because the family's data is being moved. Nothing of it was kept. */
export class WritesPausedError extends Error {
    constructor() {
        super(WRITES_FROZEN_MESSAGE);
        this.name = 'WritesPausedError';
    }
}

export const setWritesPaused = (value: boolean): void => {
    paused = value;
};
export const areWritesPaused = (): boolean => paused;
export const ensureWritesOpen = (): void => {
    if (paused) throw new WritesPausedError();
};
