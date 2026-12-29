// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { ProjectItem } from '../src/domain/types'
import { coalesceNativeProjects, nativeProjectAgents, nativeProjectMembers, projectIdentityKey, normalizeNativeProjectKeys, NativeProjectMemberStore, migrateNativeProjectUiPreferences, projectVisibleTo } from '../src/services/state/native-projects'
const row = (profile: string, agents?: string[]): ProjectItem => ({ id: 'p_123', ownerProfile: profile, name: 'p', description: '', color: '', folders: 1, sessions: 0, primaryPath: '/p', ...(agents ? { nativeAgents: agents } : {}) })

describe('native project sharing', () => {
  it('never merges legacy same-ID projects; merges native IDs and preserves previous routing when available', () => {
    expect(coalesceNativeProjects([row('a'), row('b')])).toHaveLength(2)
    const result = coalesceNativeProjects([row('a',['a','b']), row('b',['a','b'])], [row('b')])
    expect(result).toHaveLength(1); expect(result[0].ownerProfile).toBe('b')
    expect(projectIdentityKey(result[0])).toBe('@shared:p_123')
    expect(projectVisibleTo(result[0], 'a')).toBe(true); expect(projectVisibleTo(result[0], 'c')).toBe(false)
    expect(nativeProjectMembers(result[0]).map(v => v.profileId)).toEqual(['a'])
  })
  it('validates malformed membership and never loops or promotes invalid new data to legacy', () => {
    expect(nativeProjectAgents(undefined)).toBeUndefined()
    expect(nativeProjectAgents(['b','a','a'])).toEqual(['a','b'])
    expect(() => nativeProjectAgents([])).toThrow()
    expect(() => nativeProjectAgents(['a', null])).toThrow()
  })
  it('normalizes pin aliases to stable project identity and migrates UI preferences non-destructively', () => {
    const project = row('b',['a','b'])
    expect(normalizeNativeProjectKeys(['a:p_123','former:p_123','b:p_123','b:other'],[project])).toEqual(['@shared:p_123','b:other'])
    const key = 'daydayos.projectLastFile.v1'
    localStorage.setItem(key, JSON.stringify({'b:p_123': {file:'/p/demo.md'}}))
    migrateNativeProjectUiPreferences([project],localStorage)
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({'b:p_123': {file:'/p/demo.md'}, '@shared:p_123': {file:'/p/demo.md'}})
    localStorage.clear()
  })
  it('adds and removes using projects.set_agents with current full native roster, never ui_meta', async () => {
    let agents=['a','b']
    const request=vi.fn(async (method: string, params: any) => {
      if(method==='projects.set_agents') agents=params.agents
      return {project:{id:'p_123',agents}}
    })
    const store=new NativeProjectMemberStore(request)
    expect(await store.change('a','p_123','c',true)).toEqual(['a','b','c'])
    expect(await store.change('a','p_123','b',false)).toEqual(['a','c'])
    await expect(store.change('a','p_123','a',false)).rejects.toThrow()
    expect(request.mock.calls.filter(([m])=>m==='projects.set_agents').map(([,p])=>p.agents)).toEqual([['a','b','c'],['a','c']])
  })
  it('reconciles lost write response but does not retry if not confirmed or if another writer changed the before set', async () => {
    let agents=['a'], written=0
    const request=vi.fn(async (m:string,p:any) => {
      if(m==='projects.set_agents'){written++; agents=p.agents; throw new Error('lost')}
      return {project:{id:'p_123',agents}}
    })
    expect(await new NativeProjectMemberStore(request).change('a','p_123','b',true)).toEqual(['a','b'])
    expect(written).toBe(1)
    let n=0
    const racing=vi.fn(async (m:string) => { if(m==='projects.set_agents') throw new Error('must not write'); return {project:{id:'p_123',agents: ++n===1 ? ['a'] : ['a','c']}} })
    await expect(new NativeProjectMemberStore(racing).change('a','p_123','b',true)).rejects.toThrow('并发修改')
    expect(racing.mock.calls.filter(([m])=>m==='projects.set_agents')).toHaveLength(0)
  })
})

it('combines native sessions by real profile and stored ID, not by matching cwd', async () => {
  const { readSharedProjectSnapshot } = await import('../src/app/hooks/useProjectSessions')
  const getProjectBoard = vi.fn(async (profile:string,id:string) => ({id,label:'p',path:'/p',sessionCount:1,lastActive:profile==='a'?2:3,lanes:[],previewSessions:[{id:'same-id',profile,title:profile,preview:'',lastActive:profile==='a'?2:3}]}))
  const result = await readSharedProjectSnapshot({getProjectBoard}, ['a','b'], 'p_123', 50)
  expect(result.sessions.map(s=>s.profile)).toEqual(['b','a'])
  expect(result.summary.sessionCount).toBe(2)
  expect(getProjectBoard.mock.calls.map(c=>c[0])).toEqual(['a','b'])
})

it('uses the official paged room catalog and keeps owning profile identities', async () => {
  const { HermesDomainApi } = await import('../src/services/gateway/domain-api')
  const request = vi.fn(async (method: string, params: any) => {
    expect(method).toBe('groups.list_all')
    return params.offset === 0 ? {rooms:[{room_id:'same',name:'A',profile:'a',members:[]}],next_offset:1,unread_profiles:['c']}
      : {rooms:[{room_id:'same',name:'B',profile:'b',members:[]}],next_offset:null}
  })
  const api = new HermesDomainApi({request} as any)
  const result = await api.listAllGroups()
  expect(result?.groups.map(room=>[room.ownerProfile,room.roomId])).toEqual([['a','same'],['b','same']])
  expect(result?.groupErrors.c).toBeTruthy()
  const absent = new HermesDomainApi({request:vi.fn(async ()=>{throw {code:-32601}})} as any)
  await expect(absent.listAllGroups()).resolves.toBeNull()
})
