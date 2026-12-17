/**
 * @file IHouseholdDataStore.ts
 * @description Persistence port for household data. IndexedDB implements this today;
 * a future D1/API adapter can replace it without rewriting UI screens.
 */

import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import type { ChildProfileProps } from '../entities/ChildProfile.js';

export interface VoiceNoteRecord {
  id: string;
  taskId: string;
  dataUrl: string;
  createdAt: number;
}

export interface IHouseholdDataStore {
  saveChildProfile(child: ChildProfileProps): Promise<void>;
  getAllChildren(): Promise<ChildProfileProps[]>;
  deleteChildProfile(childId: string): Promise<void>;

  saveBand(band: unknown): Promise<void>;
  getAllBands(): Promise<unknown[]>;
  deleteBand(uid: string): Promise<void>;

  saveTaskDefinition(task: TaskDefinition): Promise<void>;
  getAllTaskDefinitions(): Promise<TaskDefinition[]>;

  saveExecution(execution: TaskExecution): Promise<void>;
  getAllExecutions(): Promise<TaskExecution[]>;

  saveVoiceNote(note: VoiceNoteRecord): Promise<void>;
  getVoiceNote(id: string): Promise<VoiceNoteRecord | undefined>;
  deleteVoiceNote(id: string): Promise<void>;
}
