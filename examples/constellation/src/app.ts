import { Header } from './components/Header.js';
import { loadProjects } from './services/projects';
import { formatCount } from './lib/format';

export async function start() {
  const projects = await loadProjects();
  return Header(`Your universe · ${formatCount(projects.length)} projects`);
}
