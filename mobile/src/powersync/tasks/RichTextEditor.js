import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useAppTheme } from '../../theme/ThemeProvider';
import { radii, spacing, withAlpha } from '../../theme/tokens';

// Writing with headings, lists and quotes, for a task's response. It is a web page inside the screen, given what was
// written so far once and telling every change after that: a page given it again would start over at each letter.

const TOOLS = [
  { key: 'bold', label: 'B' },
  { key: 'italic', label: 'I' },
  { key: 'h2', label: 'H2' },
  { key: 'h3', label: 'H3' },
  { key: 'bullets', label: '•' },
  { key: 'numbers', label: '1.' },
  { key: 'quote', label: '“' },
];
const MIN_HEIGHT = 180;

/** A value as a script can hold it: `<` is spelled out, so nothing written can end the script. */
const inScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

function pageFor({ content, placeholder, colors }) {
  // What was written may have come from another device, so the page runs its own script and nothing in the writing.
  const nonce = Math.random().toString(36).slice(2);
  return `<!doctype html>
<html>
  <head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
    <style>
      html, body { margin: 0; padding: 0; background: transparent; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
      #editor { min-height: 148px; padding: 14px 14px 18px; line-height: 1.45; font-size: 16px; outline: none; color: ${colors.ink}; caret-color: ${colors.accentMore}; overflow-wrap: anywhere; }
      #editor:empty:before { content: attr(data-placeholder); color: ${colors.inkMuted}; }
      h2, h3, p, ul, ol, blockquote { margin: 0 0 0.7em; }
      ul, ol { padding-left: 1.3em; }
      blockquote { border-left: 3px solid ${colors.line}; padding-left: 0.8em; color: ${colors.inkMuted}; }
      a { color: ${colors.accentMore}; }
    </style>
  </head>
  <body>
    <div id="editor" contenteditable="true"></div>
    <script nonce="${nonce}">
      const editor = document.getElementById('editor');
      editor.dataset.placeholder = ${inScript(placeholder)};
      editor.innerHTML = ${inScript(content)};
      const COMMANDS = {
        bold: ['bold'], italic: ['italic'], h2: ['formatBlock', 'h2'], h3: ['formatBlock', 'h3'],
        bullets: ['insertUnorderedList'], numbers: ['insertOrderedList'], quote: ['formatBlock', 'blockquote'],
      };
      const tell = (message) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(message));
      const tellHeight = () => tell({ type: 'height', height: Math.ceil(editor.getBoundingClientRect().height) });
      const tellChange = () => {
        const html = editor.innerHTML.trim();
        tell({ type: 'change', html: editor.textContent.trim() ? html : '' });
        // An editor holding only an empty line does not count as empty, and would hide the placeholder.
        if (html === '<br>') editor.innerHTML = '';
        tellHeight();
      };
      editor.addEventListener('input', tellChange);
      new ResizeObserver(tellHeight).observe(editor);
      window.applyTool = (name) => {
        const [command, value] = COMMANDS[name];
        editor.focus();
        document.execCommand(command, false, value);
        tellChange();
      };
      tellHeight();
    </script>
  </body>
</html>`;
}

/** `onChange` hears each change as HTML, empty when nothing is written. `value` is read as the editor opens. */
export function RichTextEditor({ value, onChange, placeholder = 'Your response' }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const webView = useRef(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  // What has been written by now, so that a page made anew, as for another theme, opens on it.
  const written = useRef(value || '');
  const source = useMemo(() => ({ html: pageFor({ content: written.current, placeholder, colors }) }), [colors, placeholder]);

  function hear(event) {
    let message;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === 'change') {
      written.current = message.html;
      onChange(message.html);
    }
    if (message.type === 'height' && Number.isFinite(message.height)) setHeight(Math.max(MIN_HEIGHT, message.height));
  }

  return (
    <View style={styles.shell}>
      <View style={styles.toolbar}>
        {TOOLS.map(({ key, label }) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`Format response with ${key}`}
            onPress={() => webView.current?.injectJavaScript(`window.applyTool && window.applyTool(${JSON.stringify(key)}); true;`)}
            style={styles.tool}
          >
            <Text style={styles.toolText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <WebView
        ref={webView}
        originWhitelist={['about:*']}
        source={source}
        onMessage={hear}
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        hideKeyboardAccessoryView
        keyboardDisplayRequiresUserAction={false}
        style={[styles.webView, { height }]}
      />
    </View>
  );
}

const createStyles = (colors) =>
  StyleSheet.create({
    shell: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelElevated, overflow: 'hidden' },
    toolbar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
      backgroundColor: withAlpha(colors.accentMore, 0.04),
    },
    tool: {
      minWidth: 38,
      minHeight: 34,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.panel,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xs,
    },
    toolText: { color: colors.ink, fontWeight: '800', fontSize: 13 },
    webView: { backgroundColor: 'transparent' },
  });
