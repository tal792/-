import type { Equipment, EqStatus, ExerciseDraft, Gym, Measurement, Mutation, Prefs, ProgramDraft, Role, Scope, Snapshot, SyncResult, Unit } from '../domain/types'

export interface Uploaded { key: string; thumb: string }
/** שכבת הנתונים. שני מימושים: Supabase (אמיתי) ומקומי בדפדפן (דמו / תצוגה מקדימה). */
export interface Repo {
  kind: 'cloud' | 'demo' | 'mine' | 'host'
  /** שינוי שהגיע ממכשיר אחר */
  watch?(f: () => void): () => void
  load(): Promise<Snapshot>
  createGym(name: string): Promise<void>
  updateGym(g: Omit<Gym, 'id'>): Promise<void>
  confirmAdult(): Promise<void>
  saveProfile(name: string, units: Unit): Promise<void>
  savePrefs(p: Prefs, limitations: string): Promise<void>
  createInvitation(role: Role, label: string, days: number): Promise<string>
  revokeInvitation(id: string): Promise<void>
  setMember(id: string, role: Role, status: 'active' | 'suspended'): Promise<void>
  setTrainerAccess(trainer: string, scopes: Scope[]): Promise<void>
  saveEquipment(e: Pick<Equipment, 'name' | 'category' | 'zone' | 'specs'> & { id?: string }): Promise<string>
  setEquipmentStatus(id: string, status: EqStatus): Promise<void>
  reportEquipment(id: string): Promise<void>
  upload(full: Blob, thumb: Blob): Promise<Uploaded>
  addMedia(equipmentId: string, u: Uploaded): Promise<void>
  removeMedia(mediaId: string, u: Uploaded): Promise<void>
  url(key: string): Promise<string>
  saveExercise(d: ExerciseDraft): Promise<string>
  reviewExercise(revisionId: string, approve: boolean, approver: string): Promise<void>
  archiveExercise(id: string, archived: boolean): Promise<void>
  saveProgram(memberId: string, d: ProgramDraft): Promise<void>
  respondProgram(versionId: string, accept: boolean): Promise<void>
  sync(m: Mutation[]): Promise<SyncResult[]>
  addMeasurement(m: Omit<Measurement, 'id'>): Promise<void>
  removeMeasurement(id: string): Promise<void>
  favorite(exerciseId: string, on: boolean): Promise<void>
  exportData(): Promise<unknown>
  deleteAccount(): Promise<void>
}
export const EMPTY: Omit<Snapshot, 'me' | 'canCreateGym'> = { gym: null, role: null, prefs: null, limitations: '', people: [], invitations: [], equipment: [], exercises: [],
  version: null, proposals: [], sessions: [], measurements: [], favorites: [], grants: [], trainees: [], overview: null }
