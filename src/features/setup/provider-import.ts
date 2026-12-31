import { modelName, modelProvider, nameOf } from './provider-catalog'
import { invalid, record, text, validProfile, type NativeSetup } from './provider-native'

export type ImportChoice = {
  id: string
  label: string
  model: string
  current: boolean
  method: 'reuse' | 'import' | 'login' | 'unavailable'
}
export type ImportOffer = ImportChoice & { provider: string }

// Only labels, identifiers and a non-secret selection revision cross this
// boundary. The plugin resolves credentials and endpoint details on its own.
export async function importOffers(api: NativeSetup, source: string): Promise<ImportOffer[]> {
  if (!validProfile(source) || source === api.profile) throw invalid()
  const result = await api.http('/api/plugins/daydayos/providers/import-options', 'POST', { source, target: api.profile })
  if (result.source !== source || result.target !== api.profile || !Array.isArray(result.choices)) throw invalid()
  return result.choices.map(raw => {
    const row = record(raw)
    const id = text(row?.id)
    const provider = modelProvider(row?.provider)
    const method = row?.method
    if (!row || !provider || !/^[a-f0-9]{32}$/.test(id) || typeof row.current !== 'boolean' ||
      (method !== 'reuse' && method !== 'import' && method !== 'login' && method !== 'unavailable')) throw invalid()
    return { id, provider, method, current: row.current, label: nameOf(provider, row.label), model: modelName(row.model) }
  })
}

export async function applyImport(api: NativeSetup, source: string, offer: ImportOffer) {
  const result = await api.http('/api/plugins/daydayos/providers/import', 'POST', { source, target: api.profile, id: offer.id })
  return result.ok === true && result.source === source && result.target === api.profile &&
    result.id === offer.id && result.provider === offer.provider
}
