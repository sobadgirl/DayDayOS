import type { FileContent, FileItem } from '../../domain/types'

export type BotDocumentSection = 'soul' | 'memories' | 'journal' | 'files'
export type BotDocument = {
  id: string
  label: string
  path: string
  kind: 'soul' | 'memory' | 'journal' | 'file' | 'skill'
  skillName?: string
  /** Native skill lookup cannot traverse some linked directories; use the exact roster-home file. */
  skillFileFallback?: boolean
}

export type BotSkill = {
  name: string
  description: string
  category: string
  enabled: boolean
  locked: boolean
  provenance?: 'agent' | 'bundled' | 'external' | 'hub'
  usage?: number
}

/** All operations are explicitly scoped to the BOT whose page initiated them. */
export interface BotProfileManagementApi {
  listDocuments(profile: string, section: BotDocumentSection): Promise<BotDocument[]>
  readDocument(profile: string, document: BotDocument): Promise<FileContent>
  saveDocument(profile: string, document: BotDocument, content: string, baseline: FileContent): Promise<void>
  listFiles(profile: string, path: string): Promise<FileItem[]>
  readFileContent(path: string, profile: string): Promise<FileContent>
  writeFile(path: string, content: string, profile: string): Promise<{ path: string; byteSize?: number }>
  getWorkspace(profile: string): Promise<string>
  setWorkspace(profile: string, path: string): Promise<void>
  listSkills(profile: string): Promise<BotSkill[]>
  getSkillDocument(profile: string, name: string): Promise<{ document: BotDocument; file: FileContent }>
  setSkillEnabled(profile: string, name: string, enabled: boolean): Promise<void>
  setSkillLocked(profile: string, name: string, locked: boolean): Promise<void>
}
