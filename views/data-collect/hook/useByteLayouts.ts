import { computed, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'
import { queryByteLayouts } from '../../../api/data-collect/collector'
import { compatibleByteLayouts, type ByteLayoutInfo } from '../../../utils/byteLayouts'

const catalog = shallowRef<ByteLayoutInfo[]>([]), loading = ref(false), failed = ref(false)
let pending: Promise<void> | undefined

function load() {
  if (!pending) {
    loading.value = true; failed.value = false
    pending = queryByteLayouts().then(response => {
      if (!response.success) throw new Error('Byte layout catalog request failed')
      catalog.value = response.result || []
    }).catch(() => { failed.value = true; pending = undefined }).finally(() => { loading.value = false })
  }
  return pending
}

/** Keep saved values intact; only the server catalog supplies selectable candidates. */
export function useByteLayouts(codecs: MaybeRefOrGetter<string | Array<string | undefined> | undefined> = undefined) {
  void load()
  const options = computed(() => compatibleByteLayouts(catalog.value, toValue(codecs)))
  return { options, loading, failed, retry: load }
}
