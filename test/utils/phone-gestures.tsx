import React from 'react';

// `react-native-gesture-handler` for a phone screen in a browser test: a mouse is the finger, already held for as long
// and moved as far as it takes to begin.

const HEARD = ['enabled', 'activateAfterLongPress', 'activeOffsetX', 'failOffsetY', 'runOnJS', 'onStart', 'onUpdate', 'onEnd'];

const Pan = () => {
    const heard: Record<string, any> = {};
    const gesture: Record<string, any> = { heard };
    for (const name of HEARD) {
        gesture[name] = (value: unknown) => {
            heard[name] = value;
            return gesture;
        };
    }
    return gesture;
};
export const Gesture = { Pan };

export function GestureDetector({ gesture: { heard }, children }: any) {
    const from = React.useRef(0);
    const at = (event: React.MouseEvent) => ({ absoluteX: event.clientX, absoluteY: event.clientY, translationX: event.clientX - from.current });
    const is = heard.enabled !== false;
    return (
        <div
            onMouseDown={(event) => {
                from.current = event.clientX;
                if (is) heard.onStart(at(event));
            }}
            onMouseMove={(event) => is && heard.onUpdate(at(event))}
            onMouseUp={(event) => is && heard.onEnd(at(event), true)}
        >
            {children}
        </div>
    );
}
export const GestureHandlerRootView = ({ testID, children }: any) => <div data-testid={testID}>{children}</div>;
