import { loudness, newId, VOICE_NAME, VOICE_STEPS } from '@/lib/data';
import type { PickedFile } from './outbox';

// Each browser records in a way of its own, and an iPhone cannot play what some of them make. So a voice message is
// made into a WAV, which everything plays, at the least that a voice sounds well in.

const RATE = 16_000;
const HEADER = 44;

/** One channel of sound as a WAV file, 16 bits to a sample. */
export function wavOf(samples: Float32Array, rate: number): ArrayBuffer {
    const file = new ArrayBuffer(HEADER + samples.length * 2);
    const view = new DataView(file);
    const word = (at: number, letters: string) => Array.from(letters).forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
    word(0, 'RIFF');
    view.setUint32(4, file.byteLength - 8, true);
    word(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    word(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    samples.forEach((sample, index) => view.setInt16(HEADER + index * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 0x7fff), true));
    return file;
}

/** All of its channels as one. */
function together(sound: AudioBuffer): Float32Array {
    const channels = Array.from({ length: sound.numberOfChannels }, (_, index) => sound.getChannelData(index));
    return channels[0]!.map((_, at) => channels.reduce((sum, channel) => sum + channel[at]!, 0) / channels.length);
}

/** How loud each stretch of it is. */
function peaksOf(samples: Float32Array): number[] {
    const stretch = Math.max(1, Math.ceil(samples.length / VOICE_STEPS));
    const peaks: number[] = [];
    for (let from = 0; from < samples.length; from += stretch) {
        let most = 0;
        for (let at = from; at < Math.min(samples.length, from + stretch); at += 1) most = Math.max(most, Math.abs(samples[at]!));
        peaks.push(most);
    }
    return loudness(peaks, VOICE_STEPS);
}

/** What was recorded, as a file to send. */
export async function voiceFile(recorded: Blob): Promise<PickedFile> {
    // Read at a rate, a sound is brought to it.
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await recorded.arrayBuffer());
    const samples = together(sound);
    const file = new File([wavOf(samples, RATE)], `${VOICE_NAME}.wav`, { type: 'audio/wav' });
    return { id: newId(), file, url: URL.createObjectURL(file), sound: { durationSec: sound.duration, waveformPeaks: peaksOf(samples) } };
}
