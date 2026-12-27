'use client';

import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import 'yet-another-react-lightbox/styles.css';

/** A message's photos over the whole window, one at a time, to look closer at. */
export default function PhotoViewer({ photos, index, onClose }: { photos: ReadonlyArray<{ name: string; src: string }>; index: number; onClose: () => void }) {
    const none = photos.length < 2 ? () => null : undefined;
    return (
        <Lightbox
            open
            index={index}
            close={onClose}
            slides={photos.map(({ name, src }) => ({ src, alt: name }))}
            plugins={[Zoom]}
            carousel={{ finite: true }}
            controller={{ closeOnBackdropClick: true }}
            render={{ buttonPrev: none, buttonNext: none }}
        />
    );
}
