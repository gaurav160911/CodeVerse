import type { Theme } from '../types';
import { palette } from '../lib/theme';

export function Header(title: string, theme: Theme = 'night') {
  return <header style={{ color: palette[theme] }}>{title}</header>;
}
