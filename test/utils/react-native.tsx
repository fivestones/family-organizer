import React from 'react';
import { vi } from 'vitest';

// Enough of React Native to draw a phone screen in a browser test: its text, its buttons with their names and states,
// and its sheets while they are open. Nothing is laid out, so what a screen looks like is not tested by this.

type Props = Record<string, any>;

const named = ({ testID, accessibilityLabel, accessibilityRole, accessibilityState = {} }: Props) => ({
    'data-testid': testID,
    'aria-label': accessibilityLabel,
    role: accessibilityRole,
    'aria-selected': accessibilityState.selected,
    'aria-expanded': accessibilityState.expanded,
    'aria-busy': accessibilityState.busy,
    'aria-disabled': accessibilityState.disabled,
});
/** Where a view with a test id is on the screen, for a test about what is in sight: `[top, height]`, and `[left, width]` where it is not as wide as a phone. Unset, it is at the top. */
export const placed = new Map<string, [top: number, height: number, left?: number, width?: number]>();
/** The device's screen, a phone's unless a test changes it. Every view is told it has all of it. */
export const screen = { width: 393, height: 852 };
/** What a list was told to scroll to. */
export const scrollTo = vi.fn();

const Box = React.forwardRef<unknown, Props>(function Box({ children, onScroll, onLayout, onStartShouldSetResponderCapture, ...props }, ref) {
    const { testID } = props;
    React.useImperativeHandle(ref, () => ({
        scrollTo,
        measureInWindow(tell: (x: number, y: number, width: number, height: number) => void) {
            const [top, height, left = 0, width = 393] = placed.get(testID) ?? [0, 0];
            tell(left, top, width, height);
        },
    }), [testID]);
    React.useEffect(() => void onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: screen.width, height: screen.height } } }), []); // eslint-disable-line react-hooks/exhaustive-deps
    return <div {...named(props)} onClickCapture={onStartShouldSetResponderCapture} onScroll={onScroll && ((event) => onScroll({ nativeEvent: { contentOffset: { y: event.currentTarget.scrollTop } } }))}>{children}</div>;
});

export const View = Box;
export const ScrollView = Box;
export const KeyboardAvoidingView = Box;
export const Image = () => null;
export const ActivityIndicator = () => <div role="progressbar" />;
export const Text = ({ children, ...props }: Props) => <span {...named(props)}>{children}</span>;
export const Pressable = ({ children, onPress, disabled, ...props }: Props) => (
    <div
        {...named(props)}
        onClick={(event) => {
            event.stopPropagation();
            if (!disabled) onPress?.();
        }}
    >
        {typeof children === 'function' ? children({ pressed: false }) : children}
    </div>
);
export const TextInput = ({ value, onChangeText, testID, accessibilityLabel, placeholder }: Props) => (
    <input data-testid={testID} aria-label={accessibilityLabel} placeholder={placeholder} value={value} onChange={(event) => onChangeText(event.target.value)} />
);
export const Switch = ({ value, onValueChange, accessibilityLabel }: Props) => <input type="checkbox" aria-label={accessibilityLabel} checked={value} onChange={(event) => onValueChange(event.target.checked)} />;
export function Modal({ visible = true, onDismiss, children }: Props) {
    const wasVisible = React.useRef(visible);
    React.useEffect(() => {
        if (wasVisible.current && !visible) onDismiss?.();
        wasVisible.current = visible;
    });
    return visible ? <div role="dialog">{children}</div> : null;
}
export const StyleSheet = { create: <T,>(styles: T) => styles, absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1 };
export const Platform = { OS: 'ios', select: (options: Props) => options.ios ?? options.default };
export const useWindowDimensions = () => ({ ...screen, scale: 3, fontScale: 1 });
export const Keyboard = { isVisible: vi.fn(() => false), addListener: () => ({ remove: () => undefined }), dismiss: vi.fn() };
export const AppState = { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) };
export const Linking = { openURL: vi.fn(async () => undefined) };
/** What a screen asks with `Alert`. A test presses one of the buttons it was given. */
export const Alert = { alert: vi.fn() };
