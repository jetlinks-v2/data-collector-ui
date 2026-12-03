import { computed, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Entry } from './model';
import type { ConditionFilterChangePayload, ConditionFilterField, ConditionFilterTerm } from '@jetlinks-web-core/components/ConditionFilter';
export const pointSearchColumns = { name: 'pointName', pointKey: 'pointKey', id: 'pointId' };
export function useMappingFields(columns: Record<string, string>) {
    const { t } = useI18n();
    return computed<ConditionFilterField[]>(() => [
        {
            dataIndex: 'keyword', title: t('GatewayBatch.keyword'),
            search: {
                type: 'string', defaultTermType: 'like', termTypeOptions: ['like'],
                handleTerms: term => ({
                    type: term.type,
                    terms: Object.keys(columns).map((column, i) => ({ column, value: term.value, termType: term.termType, type: i ? 'or' : 'and' })),
                }),
            },
        },
        ...Object.entries(columns).map(([dataIndex, label]) => ({
            dataIndex, title: t(`GatewayBatch.column.${label}`),
            search: { type: 'string', defaultTermType: 'like', termTypeOptions: ['like', 'eq'] },
        })),
    ]);
}
type ReadText<T> = Record<string, (row: T) => string | undefined>;
type Test<T> = (row: T) => boolean;
// 物模型属性和导入预览是本地数据；按已提交的条件生成谓词，不对每一行解析查询。
function predicate<T>(terms: ConditionFilterTerm[], read: ReadText<T>): Test<T> {
    const alternatives: Test<T>[][] = [];
    for (const term of terms) {
        let test: Test<T>;
        if (term.terms) {
            test = predicate(term.terms, read);
        }
        else {
            const value = String(term.value).toLowerCase(), exact = term.termType === 'eq';
            // ConditionFilter 的 like 输出为 %文本%，其中文字里的反斜杠和百分号已转义。
            const needle = exact ? value : value.slice(1, -1).replace(/\\([\\%])/g, '$1');
            const get = read[term.column!];
            test = row => {
                const text = get(row)?.toLowerCase();
                return exact ? text === needle : !!text?.includes(needle);
            };
        }
        if (!alternatives.length || term.type === 'or') {
            alternatives.push([]);
        }
        alternatives[alternatives.length - 1].push(test);
    }
    return row => alternatives.some(group => group.every(match => match(row)));
}
export function useLocalMappingFilter<T>(read: ReadText<T>) {
    const fields = useMappingFields(Object.fromEntries(Object.keys(read).map(key => [key, key])));
    const draft = ref<ConditionFilterTerm[]>([]);
    const match = shallowRef<Test<T>>();
    function apply({ terms }: ConditionFilterChangePayload) {
        match.value = terms.length ? predicate(terms, read) : undefined;
    }
    function clear() { draft.value = []; match.value = undefined; }
    return { fields, draft, match, apply, clear };
}
export function usePropertyFilter() {
    return useLocalMappingFilter<Entry>({ propertyName: p => p.name, propertyId: p => p.id });
}
