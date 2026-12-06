import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SourcePreview } from './components/SourcePreview';
describe('source highlighting', () => {
  it('highlights TSX while retaining plain text and line anchors', () => {
    const { container } = render(
      <SourcePreview
        file="app.tsx"
        content={'export const App = () => <div>hello</div>;\n// next line'}
      />,
    );
    expect(container.querySelector('.syntax-keyword')).toBeTruthy();
    expect(container.querySelector('.syntax-tag')).toBeTruthy();
    expect(screen.getByRole('code')).toHaveTextContent('hello');
    expect(container.querySelector('[data-source-line="2"]')).toBeTruthy();
  });
  it('keeps HTML-like source inert and avoids highlighting large inputs', () => {
    const { container } = render(
      <SourcePreview file="a.ts" content={'<script>alert(1)</script>' + ' '.repeat(65_536)} />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/Large file/)).toBeVisible();
    expect(container.querySelector('.syntax-keyword')).toBeNull();
  });
});
