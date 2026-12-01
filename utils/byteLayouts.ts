export interface ByteLayoutInfo {
  id: string
  name: string
  length: number
  identity: boolean
  supportedCodecs: string[]
}

/** Compatibility comes from Codec, including array element widths and custom implementations. */
export function compatibleByteLayouts(layouts: ByteLayoutInfo[], codecs?: string | Array<string | undefined>) {
  const selected = [...new Set((Array.isArray(codecs) ? codecs : [codecs]).filter((id): id is string => !!id))]
  return layouts.filter(layout => selected.every(id => layout.supportedCodecs.includes(id)))
}
