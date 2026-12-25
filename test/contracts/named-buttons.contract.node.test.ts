import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// A button that shows only a picture has to say what it does: to a screen reader, and to anyone who holds the
// pointer over it. This reads the new screens' source for a button with nothing inside it but elements that hold no
// words, and neither `aria-label`, `aria-labelledby` nor `title`. One inside a `<label>` is named by it.

const BUTTONS = new Set(['button', 'Button']);
const NAMES = new Set(['aria-label', 'aria-labelledby', 'title']);

const files = execSync("git ls-files --cached --others --exclude-standard 'components/sync/**/*.tsx' 'app/sync/**/*.tsx' components/ui/DateCarousel.tsx components/responses components/calendar", { encoding: 'utf8' })
    .split('\n')
    .filter((file) => file.endsWith('.tsx'));

/** Whether something inside could put words on the page. An expression might, unless it is only ever an element. */
function mayHaveWords(node: ts.Node): boolean {
    if (ts.isJsxText(node)) return node.text.trim() !== '';
    if (ts.isJsxExpression(node)) return node.expression !== undefined && mayHaveWords(node.expression);
    if (ts.isParenthesizedExpression(node)) return mayHaveWords(node.expression);
    if (ts.isConditionalExpression(node)) return mayHaveWords(node.whenTrue) || mayHaveWords(node.whenFalse);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return mayHaveWords(node.right);
    if (node.kind === ts.SyntaxKind.NullKeyword) return false;
    if (ts.isJsxFragment(node)) return node.children.some(mayHaveWords);
    if (ts.isJsxElement(node)) return named(node.openingElement) || node.children.some(mayHaveWords);
    if (ts.isJsxSelfClosingElement(node)) return named(node) || node.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) && ['alt', 'name', 'label'].includes(attribute.name.getText()));
    return true;
}

const named = (element: ts.JsxOpeningElement | ts.JsxSelfClosingElement) =>
    element.attributes.properties.some((attribute) => ts.isJsxSpreadAttribute(attribute) || (ts.isJsxAttribute(attribute) && NAMES.has(attribute.name.getText())));

function unnamedButtons(file: string): string[] {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'label' && node.children.some(mayHaveWords)) return;
        if (ts.isJsxElement(node) && BUTTONS.has(node.openingElement.tagName.getText()) && !named(node.openingElement) && !node.children.some(mayHaveWords)) {
            found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

describe('a button that shows only a picture', () => {
    it('says what it does', () => {
        expect(files.length).toBeGreaterThan(100);
        expect(files.flatMap(unnamedButtons)).toEqual([]);
    });
});
