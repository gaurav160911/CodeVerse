import type { Project } from '../types';
import { seedProjects } from '../data/seed';

export async function loadProjects(): Promise<Project[]> {
  return seedProjects;
}
