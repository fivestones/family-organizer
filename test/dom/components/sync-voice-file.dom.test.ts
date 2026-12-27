// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { wavOf } from '@/components/sync/messages/voice-file';

describe('a voice message as a file', () => {
    it('is a WAV of one channel, 16 bits to a sample, with what is too loud cut off', () => {
        const view = new DataView(wavOf(Float32Array.from([0, 0.5, -0.5, 2, -2]), 16_000));
        const word = (at: number) => String.fromCharCode(...Array.from({ length: 4 }, (_, index) => view.getUint8(at + index)));
        expect([word(0), word(8), word(12), word(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
        expect(view.byteLength).toBe(44 + 10);
        expect([view.getUint32(4, true), view.getUint32(40, true)]).toEqual([46, 10]);
        // Uncompressed, one channel, its rate, bytes a second, bytes a sample, bits a sample.
        expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)]).toEqual([1, 1, 16_000, 32_000, 2, 16]);
        expect(Array.from({ length: 5 }, (_, index) => view.getInt16(44 + index * 2, true))).toEqual([0, 16_384, -16_383, 32_767, -32_767]);
    });
});
