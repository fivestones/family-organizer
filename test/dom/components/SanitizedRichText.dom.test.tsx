// @vitest-environment jsdom

import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SanitizedRichText } from '@/components/responses/SanitizedRichText';

describe('SanitizedRichText', () => {
    it('keeps authored formatting while removing executable markup', () => {
        const { container } = render(
            <SanitizedRichText
                html={'<p><strong>Safe answer</strong></p><img src="x" onerror="alert(1)"><script>alert(2)</script>'}
            />
        );

        expect(screen.getByText('Safe answer')).toBeInTheDocument();
        expect(container.querySelector('strong')).toBeInTheDocument();
        expect(container.querySelector('script')).not.toBeInTheDocument();
        expect(container.querySelector('img')).not.toHaveAttribute('onerror');
    });

    it('keeps what the editor makes: headings, lists, alignment, pictures, and links that open in their own tab', () => {
        const html =
            '<h2>Dinner</h2><p style="text-align: center">See <a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/menu">the menu</a></p>' +
            '<ul><li><p>Rice</p></li></ul><ol><li><p>Lentils</p></li></ol><blockquote><p>Yum</p></blockquote><img src="/media/a.jpg" alt="A plate">';
        const { container } = render(<SanitizedRichText html={html} style={{ fontSize: 13 }} />);

        expect(container.querySelectorAll('h2, ul li, ol li, blockquote, img[alt="A plate"], p[style]')).toHaveLength(6);
        const link = screen.getByRole('link', { name: 'the menu' });
        expect(link).toHaveAttribute('href', 'https://example.com/menu');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
        expect(container.firstChild).toHaveStyle({ fontSize: '13px' });
    });

    it('does not follow a link that would run something', () => {
        render(<SanitizedRichText html={'<a href="javascript:alert(1)">press</a>'} />);
        expect(screen.getByText('press')).not.toHaveAttribute('href');
    });
});
