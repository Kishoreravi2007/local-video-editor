import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import {
  Project,
  MediaFile,
  ProjectSettings,
  RecentProject,
} from '../types';

// ============================================================
// Project Store
// ============================================================

interface ProjectState {
  // --- state ---
  currentProject: Project | null;
  mediaFiles: MediaFile[];
  recentProjects: RecentProject[];

  // --- actions ---
  createProject: (name: string, settings?: Partial<ProjectSettings>) => Project;
  loadProject: (project: Project) => void;
  saveProject: () => Project | null;
  addMediaFile: (file: MediaFile) => void;
  removeMediaFile: (fileId: string) => void;
  setMediaFiles: (files: MediaFile[]) => void;
}

const DEFAULT_SETTINGS: ProjectSettings = {
  width: 1920,
  height: 1080,
  frameRate: 30,
  backgroundColor: '#000000',
};

export const useProjectStore = create<ProjectState>((set, get) => ({
  // ---- initial state ----
  currentProject: null,
  mediaFiles: [],
  recentProjects: [],

  // ---- actions ----

  createProject: (name: string, settings?: Partial<ProjectSettings>) => {
    const now = Date.now();
    const project: Project = {
      id: uuidv4(),
      name,
      createdAt: now,
      updatedAt: now,
      settings: { ...DEFAULT_SETTINGS, ...settings },
      timeline: {
        tracks: [],
        duration: 0,
      },
      mediaFiles: [],
    };

    set({
      currentProject: project,
      mediaFiles: [],
    });

    return project;
  },

  loadProject: (project: Project) => {
    set({
      currentProject: project,
      mediaFiles: [...project.mediaFiles],
    });

    // Add / update in recent projects list
    set((state) => {
      const filtered = state.recentProjects.filter((rp) => rp.id !== project.id);
      const entry: RecentProject = {
        id: project.id,
        name: project.name,
        path: '',
        updatedAt: project.updatedAt,
      };
      return { recentProjects: [entry, ...filtered].slice(0, 10) };
    });
  },

  saveProject: () => {
    const { currentProject, mediaFiles } = get();
    if (!currentProject) return null;

    const updatedProject: Project = {
      ...currentProject,
      updatedAt: Date.now(),
      mediaFiles: [...mediaFiles],
    };

    set({ currentProject: updatedProject });

    // Update recent projects
    set((state) => {
      const filtered = state.recentProjects.filter(
        (rp) => rp.id !== updatedProject.id,
      );
      const entry: RecentProject = {
        id: updatedProject.id,
        name: updatedProject.name,
        path: '',
        updatedAt: updatedProject.updatedAt,
      };
      return { recentProjects: [entry, ...filtered].slice(0, 10) };
    });

    return updatedProject;
  },

  addMediaFile: (file: MediaFile) => {
    set((state) => ({
      mediaFiles: [...state.mediaFiles, file],
    }));
  },

  removeMediaFile: (fileId: string) => {
    set((state) => ({
      mediaFiles: state.mediaFiles.filter((f) => f.id !== fileId),
    }));
  },

  setMediaFiles: (files: MediaFile[]) => {
    set({ mediaFiles: [...files] });
  },
}));
