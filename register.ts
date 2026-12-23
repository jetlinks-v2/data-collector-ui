import i18n from '@jetlinks-web-core/locales'
import { defineAsyncComponent } from 'vue'
import type { DeviceDetailTabProvider } from '@device-manager-ui/deviceDetailProvider'

export default {
    deviceDetailTabs: {
        collectorWorkbench: {
            key: 'collectorWorkbench',
            label: () => i18n.global.t('collectorGatewayWorkbench.tab'),
            icon: 'DashboardOutlined',
            menuCode: 'data-collect',
            order: 18,
            matches: device => device.accessProvider === 'collector-gateway' || device.protocol === 'collector-gateway',
            component: defineAsyncComponent(() => import('./views/DataCollect/GatewayWorkbench/index.vue')),
            props: device => ({ device }),
        } satisfies DeviceDetailTabProvider,
    },
    components: {
        CollectorGatewayWorkbench: defineAsyncComponent(() => import('./views/DataCollect/GatewayWorkbench/index.vue')),
        // DataCollectChannel: defineAsyncComponent(() => import('./views/DataCollect/Channel/index.vue')),
        // DataCollectCollector: defineAsyncComponent(() => import('./views/DataCollect/Collector/index.vue')),
        DataCollectChannel: defineAsyncComponent(() => import('./views/DataCollect/Channel/index.vue')),
        DataCollectCollector: defineAsyncComponent(() => import('./views/DataCollect/Collector/index.vue')),
        SaveGatewayDevice: defineAsyncComponent(() => import('./views/edge/Device/Save/index.vue')),
        ResourcePage: defineAsyncComponent(() => import('./views/edge/NewResource/index.vue')),
        ResourceDetailPage: defineAsyncComponent(() => import('./views/edge/NewResource/Detail/index.vue')),
    }
}
