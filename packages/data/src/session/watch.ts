import { judge, type DeviceReport, type RunningOn, type ServerSays, type Verdict } from './check-in';
import { setWritesPaused } from './freeze';
import type { ServerResponse } from './platform';

// Keeps asking the server what it says, and telling it what this device has not sent. The app decides when to ask — as
// it starts, when it comes to the front, every minute on screen — and what to do about the answer.

export interface WatchState {
    /** `removed`: a parent took this device off the list. `shut-out`: the server no longer knows it for some other reason. */
    verdict: Verdict | 'removed' | 'shut-out';
    /** What the verdict is about, so that one restart is not tried over and over for the same reason. */
    reason: string;
}

export interface WatchOptions {
    running: RunningOn;
    /** Everything the report says besides what this device is running. */
    report(): Promise<Omit<DeviceReport, 'build' | 'backend'>>;
    send(report: DeviceReport): Promise<ServerResponse>;
}

const CARRY_ON: WatchState = { verdict: 'carry-on', reason: '' };

export class InstallationWatch {
    private state: WatchState = CARRY_ON;
    private asking: Promise<void> | null = null;
    private readonly listeners = new Set<() => void>();

    constructor(private readonly options: WatchOptions) {}

    readonly getState = (): WatchState => this.state;
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** Asks once. Asked again before the answer, it is the same question. */
    readonly check = (): Promise<void> => {
        this.asking ??= this.ask().finally(() => {
            this.asking = null;
        });
        return this.asking;
    };

    private async ask(): Promise<void> {
        const { running, report, send } = this.options;
        let next: WatchState;
        let frozen = false;
        try {
            const response = await send({ ...(await report()), build: running.build, backend: running.backend });
            if (response.status === 401) {
                const { code } = await response.json();
                next = { verdict: code === 'device_removed' ? 'removed' : 'shut-out', reason: String(code) };
            } else if (response.status === 200) {
                const says = (await response.json()) as ServerSays;
                frozen = says.installationId !== undefined && says.writesFrozen;
                next = { verdict: judge(running, says), reason: says.installationId === undefined ? says.backend : `${says.backend}/${says.dataGeneration}/${says.minClientBuild}` };
            } else {
                // A server that is starting, or is older than this and has no such route. What it last said still holds.
                return;
            }
        } catch {
            return;
        }
        // Nothing more goes to a place the family has left, either. A build that is too old still waits like the rest.
        setWritesPaused(frozen || next.verdict === 'restart');
        if (next.verdict === this.state.verdict && next.reason === this.state.reason) return;
        this.state = next;
        this.listeners.forEach((listener) => listener());
    }
}
