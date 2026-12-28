import React from 'react';
import { vi } from 'vitest';

// Enough of React Native to draw a phone screen in a browser test: its text, its buttons with their names and states,
// and its sheets while they are open. Nothing is laid out, so what a screen looks like is not tested by this.

type Props = Record<string, any>;

const named = ({ testID, accessibilityLabel, accessibilityRole, accessibilityState = {}, accessibilityValue = {} }: Props) => ({
    'data-testid': testID,
    'aria-label': accessibilityLabel,
    role: accessibilityRole,
    'aria-selected': accessibilityState.selected,
    'aria-expanded': accessibilityState.expanded,
    'aria-busy': accessibilityState.busy,
    'aria-disabled': accessibilityState.disabled,
    'aria-checked': accessibilityState.checked,
    'aria-valuetext': accessibilityValue.text,
});
/** What of how a view looks a test can ask about: its color, how clear it is, how long it takes to become so, and a size it is given. */
const lookOf = (style: Props | Props[] | undefined): Props =>
    Array.isArray(style)
        ? Object.assign({}, ...style.map((part) => Object.fromEntries(Object.entries(lookOf(part || undefined)).filter(([, value]) => value !== undefined))))
        : { backgroundColor: style?.backgroundColor, opacity: style?.opacity, width: style?.width, height: style?.height, transitionDuration: style?.transitionDuration === undefined ? undefined : `${style.transitionDuration}ms` };
/** Where a view with a test id is on the screen, for a test about what is in sight: `[top, height]`, and `[left, width]` where it is not as wide as a phone. Unset, it is at the top, and told that it is as tall as the screen. */
export const placed = new Map<string, [top: number, height: number, left?: number, width?: number]>();
/** The device's screen, a phone's unless a test changes it. Every view is told it has all of it. */
export const screen = { width: 393, height: 852 };
/** What a list was told to scroll to. */
export const scrollTo = vi.fn();

const Box = React.forwardRef<unknown, Props>(function Box({ children, onScroll, onScrollBeginDrag, onScrollEndDrag, onMomentumScrollEnd, onLayout, onStartShouldSetResponderCapture, ...props }, ref) {
    const { testID } = props;
    const element = React.useRef<HTMLDivElement>(null);
    const heard = React.useRef(onScroll);
    heard.current = onScroll;
    React.useImperativeHandle(ref, () => ({
        // It gets there at once, and says so.
        scrollTo(to: { x?: number; y?: number; animated?: boolean }) {
            scrollTo(to);
            if (!element.current) return;
            const { scrollLeft, scrollTop } = element.current;
            const { x = scrollLeft, y = scrollTop } = to;
            // Sideways it says so only if it was not there, as lists that go along with each other tell each other.
            if (to.x !== undefined && x === scrollLeft && y === scrollTop) return;
            if (to.x === undefined && to.y === undefined) return;
            Object.assign(element.current, { scrollLeft: x, scrollTop: y });
            heard.current?.({ nativeEvent: { contentOffset: { x, y } } });
        },
        scrollToEnd: () => undefined,
        flashScrollIndicators: () => undefined,
        measureInWindow(tell: (x: number, y: number, width: number, height: number) => void) {
            const [top, height, left = 0, width = 393] = placed.get(testID) ?? [0, 0];
            tell(left, top, width, height);
        },
    }), [testID]);
    React.useEffect(() => void onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: screen.width, height: placed.get(testID)?.[1] ?? screen.height } } }), []); // eslint-disable-line react-hooks/exhaustive-deps
    // A finger scrolled it, and let it come to rest.
    const scrolled = (event: React.UIEvent<HTMLDivElement>) => {
        event.stopPropagation();
        const nativeEvent = { contentOffset: { x: event.currentTarget.scrollLeft, y: event.currentTarget.scrollTop } };
        for (const hear of [onScrollBeginDrag, onScroll, onScrollEndDrag, onMomentumScrollEnd]) hear?.({ nativeEvent });
    };
    return <div ref={element} {...named(props)} style={lookOf(props.style)} onClickCapture={onStartShouldSetResponderCapture} onScroll={onScroll && scrolled}>{children}</div>;
});

/** All of its rows, from the top of the screen down: one that is `inverted` has its first at the bottom, and its header under that. */
export const FlatList = React.forwardRef<unknown, Props>(function FlatList({ data, renderItem, keyExtractor, inverted, testID, onEndReached, ListHeaderComponent = null, ListFooterComponent = null }, ref) {
    React.useImperativeHandle(ref, () => ({ scrollToIndex: scrollTo, scrollToOffset: scrollTo }), []);
    const rows = data.map((item: unknown, index: number) => <React.Fragment key={keyExtractor(item, index)}>{renderItem({ item, index })}</React.Fragment>);
    return (
        <div data-testid={testID}>
            <button onClick={onEndReached}>Reach the end</button>
            {inverted ? ListFooterComponent : ListHeaderComponent}
            {inverted ? rows.reverse() : rows}
            {inverted ? ListHeaderComponent : ListFooterComponent}
        </div>
    );
});

export const View = Box;
export const ScrollView = Box;
export const KeyboardAvoidingView = Box;
export const Image = () => null;
export const ActivityIndicator = ({ accessibilityLabel }: Props) => <div role="progressbar" aria-label={accessibilityLabel} />;
export const Text = ({ children, ...props }: Props) => <span {...named(props)}>{children}</span>;
/** A right click is a long press. A mouse button is a finger, for one that hears it come, move and go. */
export const Pressable = React.forwardRef<unknown, Props>(function Pressable({ children, onPress, onLongPress, onPressIn, onPressOut, onTouchMove, disabled, ...props }, ref) {
    const finger = (hear: ((event: unknown) => void) | undefined) => hear && ((event: React.MouseEvent) => hear({ nativeEvent: { pageX: event.clientX, pageY: event.clientY } }));
    React.useImperativeHandle(ref, () => ({ measureInWindow: (tell: (x: number, y: number, width: number, height: number) => void) => tell(0, 100, 200, 40) }), []);
    return (
        <div
            {...named(props)}
            onMouseDown={finger(onPressIn)}
            onMouseMove={finger(onTouchMove)}
            onMouseUp={finger(onPressOut)}
            onClick={(event) => {
                event.stopPropagation();
                if (!disabled) onPress?.();
            }}
            onContextMenu={
                onLongPress &&
                ((event) => {
                    event.stopPropagation();
                    if (!disabled) onLongPress();
                })
            }
        >
            {typeof children === 'function' ? children({ pressed: false }) : children}
        </div>
    );
});
export const TextInput = React.forwardRef<HTMLInputElement, Props>(({ value, onChangeText, onFocus, onBlur, onSubmitEditing, testID, accessibilityLabel, placeholder }, ref) => (
    <input ref={ref} onFocus={onFocus} onBlur={onBlur} onKeyDown={(event) => event.key === 'Enter' && onSubmitEditing?.()} data-testid={testID} aria-label={accessibilityLabel} placeholder={placeholder} value={value} onChange={(event) => onChangeText(event.target.value)} />
));
TextInput.displayName = 'TextInput';
export const Switch = ({ value, onValueChange, accessibilityLabel, disabled }: Props) => <input type="checkbox" aria-label={accessibilityLabel} disabled={disabled} checked={value} onChange={(event) => onValueChange(event.target.checked)} />;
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
const keyboardHeard = new Map<string, (event: unknown) => void>();
export const Keyboard = {
    isVisible: vi.fn(() => false),
    addListener: (name: string, hear: (event: unknown) => void) => {
        keyboardHeard.set(name, hear);
        return { remove: () => void keyboardHeard.delete(name) };
    },
    dismiss: vi.fn(),
    scheduleLayoutAnimation: vi.fn(),
};
/** The keyboard comes up with its top edge at `screenY`, or goes. */
export const moveKeyboard = (screenY: number | null) =>
    screenY === null ? keyboardHeard.get('keyboardWillHide')?.({}) : keyboardHeard.get('keyboardWillChangeFrame')?.({ endCoordinates: { screenY, height: screen.height - screenY } });
const heardOfApp = new Set<(state: string) => void>();
export const AppState = {
    currentState: 'active',
    addEventListener: (_event: string, hear: (state: string) => void) => {
        heardOfApp.add(hear);
        return { remove: () => void heardOfApp.delete(hear) };
    },
    /** A test puts the app away, or back in front. */
    change: (state: string) => heardOfApp.forEach((hear) => hear(state)),
};
export const Clipboard = { setString: vi.fn() };
export const Share = { share: vi.fn(async () => undefined) };
export const Linking = { openURL: vi.fn(async () => undefined) };
/** What a screen asks with `Alert`. A test presses one of the buttons it was given. */
export const Alert = { alert: vi.fn() };
