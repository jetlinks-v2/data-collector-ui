<template>
  <FullPage flex transparent-background :padding="0" class="cw-page">
  <div ref="root" class="collection-workspace" :class="{ 'cw-collapsed': navigation?.collapsed, 'cw-setup': !!setupProvider }" :style="{ '--cw-controls-height': `${controlsHeight}px` }">
    <ResponsiveSplitter ref="navigation" v-model:collapsed="folded" class="cw-layout" :default-size="navigationContent?.preferredWidth || 272" :min="232" :max="432" :end-min="592" collapse-on-drag :panel-title="$t('collectorWorkspace.navigation')">
      <template #start="{ compact }">
        <div class="cw-navigation-pane" :class="{ 'is-compact': compact }">
          <ObjectNavigation
            ref="navigationContent"
            :providers="providers"
            :collectors="collectors"
            :channels="channels"
            :selected="collector?.id"
            :selected-channel="selectedChannelId"
            :total="totalPoints"
            :loading="initializing || loading && !collectors.length"
            :drawer="compact"
            :controls="navigation?.startId"
            :state-action-for="objectState.action"
            @select="select"
            @select-channel="value => select(undefined, value)"
            @collapse="folded = true"
          />
        </div>
      </template>
      <template #end="{ collapsed, toggle, startId }"><main ref="main" class="cw-main">
        <div v-if="!setupProvider" class="cw-main-controls"><div ref="controlsContent" class="cw-controls-content">
        <header v-if="!setupProvider" class="cw-head">
          <div class="cw-row cw-head-identity">
            <PanelCollapseButton v-if="collapsed" class="cw-nav-trigger" collapsed :aria-controls="startId" :label="$t('collectorWorkspace.expandNavigation')" @toggle="toggle" />
            <div v-if="headingObject" ref="headingAnchor" class="cw-object-anchor"><ObjectIdentity :object="headingObject" surface="header"><template #name><h1 :title="headingObject.name">{{ headingObject.name }}</h1><small v-if="collector && !pointLoading" class="cw-heading-count">{{ pointCountLabel }}</small></template><template #status><ObjectStateButton :action="headingStateAction" :label="objectState.presentation(collector ? 'collector' : 'channel', headingObject).configuration" /><RuntimeCardMetrics :object="headingObject" :kind="collector ? 'collector' : 'channel'" variant="status" :show-configuration="false" /></template>
            <template v-if="headingObject && !batchEditor.open.value"><j-permission-button class="cw-icon-button" type="text" size="small" hasPermission="data-collect:update" :aria-label="$t(collector ? 'collectorWorkspace.collectorSettings' : 'collectorWorkspace.connection')" :title="$t(collector ? 'collectorWorkspace.collectorSettings' : 'collectorWorkspace.connection')" :aria-expanded="objectForm === (collector ? 'collector' : 'channel')" @click="openSettings(collector ? 'collector' : 'channel', $event)"><AIcon :type="objectForm === (collector ? 'collector' : 'channel') && !objectEditor?.prepared ? 'LoadingOutlined' : 'SettingOutlined'" /></j-permission-button></template>
            <a-popover v-if="collector && channel" v-model:open="channelPreviewOpen" :trigger="['click']" placement="bottomLeft" :mouse-enter-delay="0.15" :destroy-tooltip-on-hide="true" overlay-class-name="cw-workspace-popover">
              <button ref="channelAnchor" class="cw-related-channel" type="button" @keydown.esc.stop="closeChannelPreview" :aria-label="`${$t('collectorWorkspace.channel')} · ${channel.name}`" :title="`${$t('collectorWorkspace.channel')} · ${channel.name}`" :aria-expanded="channelPreviewOpen">{{ $t('collectorWorkspace.channel') }}<AIcon type="DownOutlined" /></button>
              <template #content>
                <div ref="channelPanel" class="collection-workspace cw-related-channel-panel" role="group"
                  :aria-label="channel.name" @keydown.esc.stop="closeChannelPreview" @keydown.tab="tabChannelPreview">
                  <ObjectIdentity :object="channel" surface="channel">
                    <template #name>
                      <button class="cw-channel-label cw-channel-link" :title="channel.name" @click="channelPreviewOpen = false; select(undefined, channel)">{{ channel.name }}</button>
                    </template>
                    <template #status>
                      <ObjectStateButton :action="channelStateAction" :before="prepareChannelConfirm" :label="objectState.presentation('channel', channel).configuration" />
                    </template>
                  </ObjectIdentity>
                  <div class="cw-related-channel-actions">
                    <RuntimeCardMetrics :object="channel" kind="channel" />
                    <j-permission-button type="text" size="small" hasPermission="data-collect:update" @click="channelPreviewOpen = false; openSettings('channel', $event)">
                      <AIcon type="SettingOutlined" />{{ $t('collectorWorkspace.connection') }}
                    </j-permission-button>
                  </div>
                </div>
              </template>
            </a-popover>
            </ObjectIdentity></div>
            <template v-if="!headingObject"><WorkspaceIcon class="cw-heading-icon" name="grid" :size="25" /><h1>{{ choosingProvider || setupProvider ? $t('collectorWorkspace.newCollection') : $t('PointWorkspace.allPoints') }}</h1><small v-if="!choosingProvider && !initializing && !pointLoading && !error" class="cw-heading-count">{{ pointCountLabel }}</small></template>
          </div>
          <div class="cw-row cw-head-utilities">
            <div v-if="batchEditor.open.value" ref="batchHeading" class="cw-batch-heading-target" />
            <div v-if="pointScope && collectors.length && !choosingProvider" v-show="!batchEditor.open.value" class="cw-row cw-head-actions">
              <j-permission-button size="small" type="primary" hasPermission="data-collect:add" :disabled="batchBusy || saving || pointLoading" :aria-label="$t('collectorWorkspace.newPoint')" :title="$t('collectorWorkspace.newPoint')" @click="pointAction('add')"><AIcon type="PlusOutlined" /><span class="cw-primary-action-label">{{ $t('collectorWorkspace.newPoint') }}</span></j-permission-button>
              <j-permission-button size="small" type="text" hasPermission="data-collect:update" :aria-label="batchEntryLabel" :disabled="batchBusy || saving || pointLoading || ordering || draft.hasCurrentChanges.value" :title="draft.hasCurrentChanges.value ? $t('collectorList.applyDraft') : $t('collectorBatch.entryHint')" @click="pointAction('batch')"><AIcon type="EditOutlined" /><span class="cw-primary-action-label">{{ batchEntryLabel }}</span></j-permission-button>
              <WorkspacePointTools v-if="collector" ref="pointTools" :key="collector.id" :collector="collector" compact :disabled="batchBusy || saving" @saved="data.refreshPointsAfterWrite" />
            </div>
            <template v-if="(!pointScope || !collectors.length) && !choosingProvider && !setupProvider"><j-permission-button hasPermission="data-collect:add" size="small" type="primary" @click="startCollection"><AIcon type="PlusOutlined" />{{ $t('collectorWorkspace.newCollection') }}</j-permission-button></template>
            <DiagnosticTrigger
              v-if="headingObject && !batchEditor.open.value"
              :open="diagnosticId === headingObject.id"
              :label="$t('collectorWorkspace.diagnostics')"
              @visibility="visible => visible ? diagnose(collector ? 'collector' : 'channel', headingObject!) : closeDiagnostic()"
            >
              <DiagnosticContent :state="diagnosticState" :context="diagnosticContext" @close="closeDiagnostic" />
            </DiagnosticTrigger>
            <a-button v-else-if="pointScope && collectors.length && !choosingProvider && !batchEditor.open.value"
              type="text" size="small" class="cw-diagnostic-trigger" :disabled="batchBusy || saving"
              :aria-label="$t('collectorWorkspace.diagnostics')" :title="$t('collectorWorkspace.diagnostics')" @click="pointAction('diagnose')">
              <AIcon type="FileSearchOutlined" /><span class="cw-action-label">{{ $t('collectorWorkspace.diagnostics') }}</span>
            </a-button>
            <a-popover v-if="!batchEditor.open.value" v-model:open="moreOpen" trigger="click" placement="bottomRight" overlay-class-name="cw-workspace-popover cw-actions-overlay">
              <button ref="moreTrigger" type="button" class="cw-icon-button" :aria-label="$t('collectorWorkspace.more')" :title="$t('collectorWorkspace.more')" :aria-expanded="moreOpen" @keydown.tab="focusMore" @keydown.down="focusMore" @keydown.esc.stop="closeMore"><AIcon type="MoreOutlined" /></button>
              <template #content><div ref="moreActions" class="cw-overflow-actions" role="group" :aria-label="$t('collectorWorkspace.more')" @click="moreOpen = false" @keydown.tab="focusMore" @keydown.esc.stop="closeMore">
                <div v-if="headingObject" class="cw-overflow-context" @click.stop>
                  <j-permission-button v-if="headingStateAction" hasPermission="data-collect:update" type="text"
                    :aria-label="headingStateAction.title" :title="headingStateAction.title"
                    :pop-confirm-before="() => { closeMore(); headingStateAction?.before() }" :pop-confirm="headingStateAction.confirm">
                    <SelectOption :icon="headingStateAction.icon" :label="headingStateAction.label" />
                  </j-permission-button>
                  <j-permission-button
                    v-if="objectDeleteAction"
                    hasPermission="data-collect:delete"
                    type="text"
                    danger
                    :disabled="objectDeleteAction.disabled || objectState.busy.value || batchBusy || saving || objectEditor?.saving"
                    :tooltip="objectDeleteAction.tooltip"
                    :pop-confirm-before="closeMore"
                    :pop-confirm="{ ...objectDeleteAction.popConfirm, content: headingObject.name }"
                  >
                    <SelectOption :icon="objectDeleteAction.icon" :label="objectDeleteAction.text" />
                  </j-permission-button>
                </div>
                <a-divider v-if="headingObject" />
                <template v-if="pointScope && collectors.length && !choosingProvider">
                  <j-permission-button type="text" hasPermission="data-collect:view" :loading="listReading" :disabled="batchBusy || saving || !!data.pointTrial.singles.size" @click="data.trial()">
                    <SelectOption :icon="listReading ? undefined : 'PlayCircleOutlined'" :label="$t('collectorWorkspace.read')" :description="$t('collectorWorkspace.readVisibleHint')" />
                  </j-permission-button>
                  <template v-if="pointTools?.canBrowse">
                    <j-permission-button type="text" hasPermission="data-collect:add" :disabled="batchBusy || saving" @click="pointTools?.browse()">
                      <SelectOption icon="ApartmentOutlined" :label="$t('collectorWorkspace.browsePoints')" :description="$t('collectorWorkspace.browsePointsHint')" />
                    </j-permission-button>
                  </template>
                  <j-permission-button type="text" hasPermission="data-collect:add" :disabled="batchBusy || saving" @click="pointAction('import')">
                    <SelectOption icon="ImportOutlined" :label="$t('Point.index.400149-2')" :description="$t('collectorWorkspace.importPointsHint')" />
                  </j-permission-button>
                  <a-divider />
                </template>
                <template v-if="!collector">
                  <template v-if="pointScope && collectors.length && !choosingProvider">
                    <j-permission-button type="text" hasPermission="data-collect:add" :disabled="batchBusy || saving" @click="startCollection">
                      <SelectOption icon="PlusOutlined" :label="$t('collectorWorkspace.newCollection')" />
                    </j-permission-button>
                  </template>
                  <j-permission-button type="text" hasPermission="data-collect:add" @click="collectImport?.openImport('importCollector', channel)">
                    <SelectOption icon="ImportOutlined" :label="$t('PointWorkspace.importCollector')" :description="$t('collectorWorkspace.importCollectorsHint')" />
                  </j-permission-button>
                  <template v-if="!channel">
                    <j-permission-button type="text" hasPermission="data-collect:add" @click="collectImport?.openImport('importChannel')">
                      <SelectOption icon="ImportOutlined" :label="$t('PointWorkspace.importChannel')" />
                    </j-permission-button>
                  </template>
                  <a-divider />
                </template>
                <template v-if="!choosingProvider">
                  <j-permission-button hasPermission="data-collect:view" type="text" :disabled="batchBusy || saving" @click="moreTrigger?.focus(); pointLookup.open.value = true">
                    <SelectOption icon="SearchOutlined" :label="$t('collectorPointLookup.title')" :description="$t('collectorPointLookup.hint')" />
                  </j-permission-button>
                </template>
                <a-button type="text" @click="advanced = true">
                  <SelectOption icon="ControlOutlined" :label="$t('collectorWorkspace.advanced')" :description="$t('collectorOptions.advancedHint')" />
                </a-button>
              </div></template>
            </a-popover>
          </div>
        </header>
        <div v-if="choosingProvider" class="cw-toolbar cw-between cw-provider-heading">
          <h2>{{ $t('collectorWorkspace.selectPlugin') }}</h2>
          <a-button type="text" size="small" @click="choosingProvider = false"><AIcon type="ArrowLeftOutlined" />{{ $t('collectorWorkspace.back') }}</a-button>
        </div>
        <template v-else>
        <div v-if="batchEditor.open.value" ref="batchTools" class="cw-toolbar" />
        <div v-if="!batchEditor.open.value" class="cw-toolbar" :class="{ 'cw-selecting': selection.selecting }">
          <div v-if="!selection.selecting" class="cw-toolbar-query">
            <button v-if="headingObject" type="button" class="cw-scope-back" :title="returnTitle" :aria-label="returnTitle" :disabled="batchBusy || saving || configurationEditor?.saving" @click="returnToList"><AIcon type="ArrowLeftOutlined" /><span>{{ $t(returnChannel ? 'collectorNavigation.collectors' : 'PointWorkspace.allPoints') }}</span></button>
            <strong v-if="!pointScope" class="cw-list-total cw-list-title">{{ $t('collectorNavigation.collectors') }}<span v-if="!loading && !initializing && !error"> · {{ total }}</span></strong>
            <div class="cw-toolbar-search">
              <WorkspaceSearch
                :key="collector?.id ?? (pointScope ? 'points' : 'collectors')"
                :points="pointScope"
                :value="pointScope ? pointSearch : search"
                :label="$t(pointScope ? 'collectorWorkspace.searchPoints' : 'collectorWorkspace.searchCollectors')"
                :disabled="batchBusy"
                @update:value="value => { if (pointScope) pointSearch = value; else search = value }"
                @search="data.updateSearch.flush()"
              />
            </div>
            <WorkspaceListControl v-if="pointScope" v-model:value="pointState" :label="$t('collectorControls.filter')" icon="FilterOutlined" :active="Boolean(pointState)" :disabled="batchBusy" @change="data.filterPoints" @open-change="data.loadStateCounts" :options="stateOptions" />
            <WorkspaceListControl v-else v-model:value="collectorState" :label="$t('collectorControls.filter')" icon="FilterOutlined" :active="Boolean(collectorState)" :options="stateOptions" @change="data.filterCollectors" @open-change="data.loadStateCounts" />
          </div>
          <a-dropdown v-if="pointScope && currentDrafts?.length" :trigger="['click']">
            <a-button type="text" size="small" class="cw-draft-link" :disabled="saving">
              <AIcon type="EditOutlined" />{{ $t('collectorPointDraft.unsaved') }} · {{ currentDrafts.length }} <AIcon type="DownOutlined" />
            </a-button>
            <template #overlay>
              <a-menu @click="locateDraft(String($event.key))">
                <a-menu-item v-for="item in currentDrafts" :key="item.id">
                  {{ item.name || (item.id.startsWith('_new:') ? $t('collectorWorkspace.newPoint') : item.id) }}<span v-if="item.pointKey"> · {{ item.pointKey }}</span>
                </a-menu-item>
              </a-menu>
            </template>
          </a-dropdown>
          <PointBatchToolbar v-if="pointScope" :state="selection" @start="startBatch" @all="batch.all" @clear="batch.clear" @run="batch.run" />
          <div v-if="!selection.selecting" class="cw-toolbar-view">
            <WorkspaceListControl v-if="pointScope" v-model:value="pointSort" :label="$t('collectorControls.sort')" icon="SortAscendingOutlined" :disabled="batchBusy" :options="sortOptions" @change="data.filterPoints" />
            <WorkspaceListControl v-else v-model:value="collectorSort" :label="$t('collectorControls.sort')" icon="SortAscendingOutlined" :options="sortOptions.filter(option => !['pointKey', 'gap', 'favorite'].includes(option.value))" @change="data.filterCollectors" />
            <a-tooltip v-if="indexTime && (runtimeSort(pointScope ? pointSort : collectorSort) || runtimeFilter(pointScope ? pointState : collectorState))" :title="$t('collectorList.snapshotHint', { time: new Date(indexTime).toLocaleTimeString() })"><a-button type="text" size="small" :aria-label="$t('collectorList.refreshOrder')" :loading="ordering" @click="pointScope ? data.filterPoints() : data.filterCollectors()"><AIcon type="ReloadOutlined" /></a-button></a-tooltip>
            <template v-if="pointScope">
              <button class="cw-icon-button" :aria-label="$t(paused ? 'collectorWorkspace.resume' : 'collectorWorkspace.pause')" :title="$t(paused ? 'collectorWorkspace.resume' : 'collectorWorkspace.pause')" :aria-pressed="paused" @click="paused = !paused"><AIcon :type="paused ? 'PlayCircleOutlined' : 'PauseCircleOutlined'" /></button>
              <a-segmented v-if="!inline" v-model:value="view" size="small" :options="[{value:'cards',payload:{icon:'AppstoreOutlined',title:$t('collectorWorkspace.cards')}},{value:'table',payload:{icon:'UnorderedListOutlined',title:$t('collectorWorkspace.table')}}]"><template #label="{payload}"><span :title="payload.title" :aria-label="payload.title"><AIcon :type="payload.icon" /></span></template></a-segmented>
            </template>
          </div>
        </div>
        </template>
        </div></div>
        <div ref="content" class="cw-main-content" tabindex="-1">
        <ProviderChooser v-if="choosingProvider" :providers="providers" @select="provider => { setupProvider = provider; choosingProvider = false }" />
        <CollectionSetup v-else-if="setupProvider" ref="configurationEditor" :key="setupProvider.id" :provider="setupProvider" :channels="channels" :channel-id="selectedChannelId" @cancel="cancelSetup" @navigation="navigation?.toggle()" @saved="onCollectionCreated" />
        <template v-else>
        <PointReadFeedback v-if="data.trialState.value.scope === 'list' && data.trialState.value.total" :state="data.trialState.value" @stop="data.stopTrial" />
        <a-alert v-if="error" :message="error" type="error" show-icon><template #action><a-button size="small" @click="refresh">{{ $t('collectorWorkspace.retry') }}</a-button></template></a-alert>
        <a-alert v-if="data.collectorCountRefreshError.value" :message="data.collectorCountRefreshError.value" type="error" show-icon><template #action><a-button size="small" @click="data.refreshCollectorCounts">{{ $t('collectorWorkspace.retry') }}</a-button></template></a-alert>
        <a-alert v-if="data.ordinaryPoints.value && data.pointScopeTotalError.value" :message="data.pointScopeTotalError.value" type="error" show-icon><template #action><a-button size="small" @click="data.retryPointScopeTotal">{{ $t('collectorWorkspace.retry') }}</a-button></template></a-alert>
        <a-alert v-if="(valueError || paused) && (pointScope ? points.length : collectors.length)" class="cw-stream-feedback" :description="valueError || undefined" :message="$t(valueError ? 'collectorWorkspace.streamDisconnected' : 'collectorWorkspace.paused')" :type="valueError ? 'warning' : 'info'" show-icon><template #action><a-button type="link" size="small" @click="valueError ? data.retryObservation() : paused = false">{{ $t(valueError ? 'collectorWorkspace.retry' : 'collectorWorkspace.resume') }}</a-button></template></a-alert>
        <PointBatchEditor v-if="collector && batchEditor.open.value" ref="configurationEditor" :state="batchEditor" :heading-target="batchHeading" :tools-target="batchTools" />
        <WorkspaceSkeleton v-else-if="pointScope ? (initializing || pointLoading || (data.ordinaryPoints.value && data.pointPageLoading.value)) && !points.length : (loading || initializing) && !collectors.length" :kind="pointScope ? view === 'table' && !inline ? 'table' : 'points' : 'collectors'" />
        <a-spin v-else :spinning="loading || ordering">
          <template v-if="pointScope">
            <PointCollection ref="pointCollection" v-bind="pointPageProps" :owner-name="collector ? undefined : ownerName" :points="selection.selecting && data.ordinaryPoints.value ? points : filteredPoints" :configuration-hint="pointConfigurationHint" :has-draft="draft.hasPointDraft" :point-draft="draft.pointDraft" :selected="objectForm ? undefined : editingId" :editor="{ready: mountedEditor === model && !selectedLoading ? model?.id : undefined, error: selectedError}" :inline="inline" :view="view" :selection="selection" @reach-bottom="data.loadNextPointPage" @retry-page="data.retryPointPage" @check="batch.toggle" @checks="batch.check" @select="selectPoint" @diagnostic-visibility="diagnosticVisibility" @visible="visiblePoints" @editor-target="editorTarget = $event" @close-editor="closePoint">
              <template #diagnostic><DiagnosticContent :state="diagnosticState" embedded /></template>
              <template #favorite="{ point }">
                <a-button v-if="!selection.selecting && !point.id.startsWith('_new:')" type="text" size="small"
                  class="cw-favorite" :aria-pressed="favorites.has(point.id)"
                  :aria-label="$t(favorites.has(point.id) ? 'collectorGatewayWorkbench.unfavorite' : 'collectorGatewayWorkbench.favorite')"
                  :title="$t(favorites.has(point.id) ? 'collectorGatewayWorkbench.unfavorite' : 'collectorGatewayWorkbench.favorite')"
                  @click.stop="toggleFavorite(point.id)">
                  <AIcon :type="favorites.has(point.id) ? 'StarFilled' : 'StarOutlined'" />
                </a-button>
              </template>
              <template #commands="{ point }">
                <PointIo
                  v-if="!point.id.startsWith('_new:')"
                  :point="point"
                  :parent-enabled="stateValue(data.pointOwner(point.id)?.state) === 'enabled'"
                  :configuration-hint="pointConfigurationHint(point)"
                  :selecting="selection.selecting"
                  :busy="saving || batchBusy || draft.hasPointDraft(point.id)"
                  :writing="pendingWrite === point.id"
                  :trial="data.pointTrial.singles.get(point.id)?.state.value || data.trialState.value"
                  @history="history.show(point, $event)"
                  @read="readPoint(point)"
                  @stop="data.pointTrial.singles.get(point.id)?.stop()"
                  @write="openPointWrite(point)"
                />
              </template>
              <template #empty><WorkspaceEmpty v-if="!error" kind="point" :filtered="emptyPointFiltered">
                <a-button v-if="emptyPointFiltered" @click="clearListFilters">{{ $t('collectorWorkspace.empty.clear') }}</a-button>
                <template v-else-if="!collectors.length"><j-permission-button type="primary" hasPermission="data-collect:add" @click="startCollection"><AIcon type="PlusOutlined" />{{ $t('collectorWorkspace.newCollection') }}</j-permission-button></template>
                <template v-else><j-permission-button type="primary" hasPermission="data-collect:add" @click="pointAction('add')"><AIcon type="PlusOutlined" />{{ $t('collectorWorkspace.newPoint') }}</j-permission-button><template v-if="pointTools?.canBrowse"><j-permission-button hasPermission="data-collect:add" @click="pointTools.browse()">{{ $t('collectorWorkspace.browsePoints') }}</j-permission-button></template><j-permission-button hasPermission="data-collect:add" @click="pointAction('batch')">{{ $t('collectorWorkspace.empty.batchAdd') }}</j-permission-button></template>
              </WorkspaceEmpty></template>
            </PointCollection>
          </template>
          <template v-else><CollectorOverview :collectors="filteredCollectors" :providers="providers" :state-action-for="objectState.action" :state-for="objectState.presentation" :can-update="auth.hasPermission('data-collect:update')" @select="select" @edit="(value, anchor, trigger) => editObject({kind:'collector',object:value,anchor,trigger,surface:'card'})" /><WorkspaceEmpty v-if="!filteredCollectors.length && !loading && !error" kind="collector" :filtered="Boolean(data.scopedCollectors.value.length && collectorFiltered)"><a-button v-if="data.scopedCollectors.value.length && collectorFiltered" @click="clearListFilters">{{ $t('collectorWorkspace.empty.clear') }}</a-button><template v-else><j-permission-button type="primary" hasPermission="data-collect:add" @click="choosingProvider = true"><AIcon type="PlusOutlined" />{{ $t('collectorWorkspace.newCollection') }}</j-permission-button></template></WorkspaceEmpty></template>
        </a-spin>
        </template>
        </div>
      </main></template>
    </ResponsiveSplitter>
    <a-modal v-if="choosingAction" :open="true" :title="actionTitle" :ok-button-props="{ disabled: !actionCollector }" @cancel="cancelPointAction" @ok="confirmPointAction">
      <a-form layout="vertical">
        <a-form-item :label="$t('collectorWorkspace.collector')" required>
          <a-select v-model:value="actionCollector" show-search option-filter-prop="label" :options="actionOptions" />
        </a-form-item>
      </a-form>
    </a-modal>
    <WorkspacePointLookup :state="pointLookup" />
    <PointHistoryPanel :state="history" />
    <WritePoint
      v-if="writeTarget"
      :key="writeTarget.id"
      :data="writeTarget"
      @close="writeTarget = undefined"
      @save="writeTarget = undefined"
    />
    <ObjectEditorOverlay v-if="objectTarget && objectValue" :open="!!objectForm" :ready="!!objectEditor?.prepared" :kind="objectTarget.kind" :identity="objectKey" :anchor="objectTarget.anchor" :trigger="objectTarget.trigger" :viewport="main" :surface="objectTarget.surface" @close="restoreFocus => editObject(undefined, restoreFocus)"><ObjectConfiguration ref="objectEditor" :key="objectKey" :kind="objectTarget.kind" :value="objectValue" :channels="channels" :providers="providers" :surface="objectTarget.surface" :draft="objectDraft" :shared-count="sharedCount" :state-changing="objectStateBusy" :state-action="editorStateAction" @close="editObject()" @saved="objectSaved" /></ObjectEditorOverlay>
    <Teleport v-if="editorCollector && (editingId || model)" :to="objectForm ? '#cw-editor-parking' : editorTarget || '#cw-editor-parking'">
      <PointEditorError v-if="selectedError && editingSummary" :point="editingSummary" :error="selectedError" @close="closePoint" @retry="data.loadPointDetails" />
      <PointEditor
        v-else-if="model && !selectedLoading"
        :key="`${editorCollector.id}:${model.id}:${stateValue(model.state)}:${revision}`"
        :model="model"
        :collector="editorCollector"
        :resolved="selectedPoint"
        :dirty="dirty"
        :saving="saving"
        :error="draftError"
        @apply="applyPointDraft"
        @restore="draft.restore"
        @cancel-new="cancelNew"
        @close="closePoint"
        @ready="mountedEditor = $event"
        @diagnostic-visibility="diagnosticVisibility(selectedPoint || model, $event)"
      >
        <template #actions>
          <j-permission-button
            v-if="pointStateAction"
            size="small"
            type="text"
            hasPermission="data-collect:action"
            :disabled="dirty || saving || selection.busy || selection.blocked || pendingWrite === model.id"
            :tooltip="dirty || selection.blocked ? { title: $t('collectorList.applyDraft') } : undefined"
            @click="batch.run(pointStateAction, model.id)"
          >
            <AIcon :type="pointStateAction === 'enable' ? 'PlayCircleOutlined' : 'PauseCircleOutlined'" />
            {{ $t('collectorListActions.' + pointStateAction) }}
          </j-permission-button>
          <j-permission-button
            v-if="pointDeleteAction"
            size="small"
            type="text"
            danger
            hasPermission="data-collect:delete"
            :disabled="dirty || saving || batchBusy"
            :tooltip="dirty ? { title: $t('collectorList.applyDraft') } : undefined"
            :pop-confirm="{ ...pointDeleteAction.popConfirm, content: model.name }"
          >
            <AIcon :type="pointDeleteAction.icon" />
            {{ pointDeleteAction.text }}
          </j-permission-button>
        </template>
        <template #diagnostic>
          <DiagnosticContent
            :state="diagnosticState"
            embedded
          />
        </template>
      </PointEditor>
    </Teleport>
    <div id="cw-editor-parking" hidden />
    <a-drawer v-model:open="advanced" :width="'min(1200px, 100vw)'" :title="$t('collectorWorkspace.advanced')" destroy-on-close><LegacyWorkspace v-if="advanced" /></a-drawer>
    <CollectImport ref="collectImport" :channel-list="channels" :providers="providers" />
  </div>
  </FullPage>
</template>
<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onScopeDispose, provide, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { PanelCollapseButton, ResponsiveSplitter, SelectOption } from '@jetlinks-web-core/components'
import { useAuthStore } from '@jetlinks-web-core/store'
import { useCollectionWorkspace } from './hook/useCollectionWorkspace'
import { pointFavoritesScope } from '../../utils/pointFavorites'
import { usePointBatchEditor } from './hook/usePointBatchEditor'
import { useWorkspacePointLookup } from './hook/useWorkspacePointLookup'
import { usePointHistory } from './hook/usePointHistory'
import { useObjectState, workspaceObjectStateKey, workspaceStateConfirmingKey } from './hook/useObjectState'
import ObjectNavigation from './components/workspace/ObjectNavigation.vue'
import CollectorOverview from './components/workspace/CollectorOverview.vue'
import RuntimeCardMetrics from './components/workspace/RuntimeCardMetrics.vue'
import WorkspaceIcon from './components/workspace/WorkspaceIcon.vue'
import WorkspaceListControl from './components/workspace/WorkspaceListControl.vue'
import ObjectIdentity from './components/workspace/ObjectIdentity.vue'
import ObjectStateButton from './components/workspace/ObjectStateButton.vue'
import ObjectEditorOverlay from './components/workspace/ObjectEditorOverlay.vue'
import PointCollection from './components/workspace/PointCollection.vue'
import PointEditorError from './components/workspace/PointEditorError.vue'
import PointBatchToolbar from './components/workspace/PointBatchToolbar.vue'
import PointReadFeedback from './components/workspace/PointReadFeedback.vue'
import WorkspacePointTools from './components/workspace/WorkspacePointTools.vue'
import WorkspaceSearch from './components/workspace/WorkspaceSearch.vue'
import CollectImport from './Left/components/CollectImport.vue'
import WorkspaceSkeleton from './components/workspace/WorkspaceSkeleton.vue'
import WorkspaceEmpty from './components/workspace/WorkspaceEmpty.vue'
import WorkspacePointLookup from './components/workspace/WorkspacePointLookup.vue'
import DiagnosticTrigger from './components/workspace/DiagnosticTrigger.vue'
import { stateValue, type CollectorObject, type PointRow } from '../../types/workspace'
import { getChannelActions, getCollectorActions, getPointActions } from './utils'
import { loadWorkspacePoint } from '../../api/data-collect/workspace'
import { onlyMessage } from '@jetlinks-web/utils'
import PointIo from './components/workspace/PointIo.vue'
import { runtimeSort, runtimeFilter } from '../../utils/workspaceList'
import './components/workspace/workspace.less'
import './components/workspace/configuration.less'
const WritePoint = defineAsyncComponent(() => import('./components/Point/components/WritePoint.vue'))
const LegacyWorkspace = defineAsyncComponent(() => import('./LegacyWorkspace.vue'))
const ObjectConfiguration = defineAsyncComponent(() => import('./components/workspace/ObjectConfiguration.vue'))
const CollectionSetup = defineAsyncComponent(() => import('./components/workspace/CollectionSetup.vue'))
const PointEditor = defineAsyncComponent(() => import('./components/workspace/PointEditor.vue'))
const DiagnosticContent = defineAsyncComponent(() => import('./components/workspace/DiagnosticContent.vue'))
const ProviderChooser = defineAsyncComponent(() => import('./components/workspace/ProviderChooser.vue'))
const PointBatchEditor = defineAsyncComponent(() => import('./components/workspace/PointBatchEditor.vue'))
const PointHistoryPanel = defineAsyncComponent(() => import('./components/workspace/PointHistoryPanel.vue'))
const route = useRoute(), router = useRouter(), workspacePath = route.path
const favoriteScope = () => route.path ? pointFavoritesScope('edge-runtime') : ''
const { data, runtime, draft, batch, objectStateBusy, hasObjectDraft, root, main, content, navigation, editorTarget, configurationEditor, objectTarget, objectKey, objectValue, objectDraft, objectEditor, sharedCount, objectSaved, folded, inline, view, editingId, advanced, objectForm, choosingProvider, setupProvider, startCollection, diagnosticId, diagnosticState, refresh, select, returnChannel, returnToList, cancelSetup, editObject, selectPoint, startBatch, closePoint, addPoint, cancelNew, diagnose, diagnosticVisibility, closeDiagnostic, visiblePoints } = useCollectionWorkspace({ pagedPoints: true, favoriteScope })
const navigationContent = ref<InstanceType<typeof ObjectNavigation>>()
const history = usePointHistory(data, point => selectPoint(point.id))
const controlsContent = ref<HTMLElement>()
const { height: mainControlsHeight } = useElementSize(controlsContent)
const controlsHeight = computed(() => navigation.value?.compact || navigation.value?.collapsed ? mainControlsHeight.value : Math.max(navigationContent.value?.controlsHeight || 0, mainControlsHeight.value))
const { pointScope, collector, channel, selectedChannelId, collectors, filteredCollectors, channels, providers, points, filteredPoints, selectedPoint, selectedLoading, selectedError, initializing, loading, pointLoading, ordering, indexTime, error, valueError, paused, total, search, pointSearch, pointState, collectorState, pointSort, collectorSort } = data
const headingAnchor=ref<HTMLElement>(),channelAnchor=ref<HTMLElement>(),channelPreviewOpen=ref(false)
const pointCollection=ref<InstanceType<typeof PointCollection>>()
const pointPageProps = computed(() => data.ordinaryPoints.value ? {
  pageTotal: data.pointTotal.value,
  pageHasMore: data.pointHasMore.value,
  pageLoading: data.pointPageLoading.value,
  pageError: data.pointPageError.value,
  pageKey: data.pointQuery.value?.key,
} : { pageKey: data.pointFavoriteOrderKey.value })
const pointLookup=useWorkspacePointLookup(data,select,pointCollection)
const headingObject=computed(()=>collector.value || (selectedChannelId.value ? channel.value : undefined))
const editorCollector = computed(() => data.pointOwner(data.selectedPointId.value))
function pointConfigurationHint(point: PointRow) {
  if (point.id.startsWith('_new:')) return ''
  const owner = data.pointOwner(point.id)
  const reasons: string[] = []
  function describe(type: 'point' | 'collector' | 'channel', value?: CollectorObject) {
    const state = stateValue(value?.state)
    if (state === 'enabled') return
    const label = t(state === 'disabled' ? 'collectorWorkspace.disabled' : 'collectorObjectState.unknown')
    reasons.push(t('collectorObjectState.configuration', { type: t(type === 'point' ? 'collectorObjectState.point' : 'collectorWorkspace.' + type), label }))
  }
  describe('point', point)
  describe('collector', owner)
  if (owner?.channelId) describe('channel', data.parentChannel(owner))
  return reasons.join(' · ')
}
const ownerName = (point: PointRow, compact = false) => {
  const owner = data.pointOwner(point.id)
  if (!owner) return point.collectorId
  return compact ? owner.name : [owner.name, owner.channelName].filter(Boolean).join(' · ')
}
const returnTitle = computed(() => returnChannel.value
  ? `${t('collectorNavigation.backCollectors')} · ${returnChannel.value.name}`
  : `${t('collectorWorkspace.back')} · ${t('PointWorkspace.allPoints')}`)
const totalPoints = computed(() => {
  if (error.value && !collectors.value.length) return undefined
  return collectors.value.reduce((sum, item) =>
    sum + (item.pointNumber ?? ((item.pointStateCount?.running || 0) + (item.pointStateCount?.stopped || 0))), 0)
})
const auth = useAuthStore()
const objectState = useObjectState(data, {
  busy: objectStateBusy,
  canUpdate: () => auth.hasPermission('data-collect:update'),
  blocked: () => Boolean(initializing.value || loading.value || selection.value.busy || saving.value ||
    batchEditor.open.value || objectEditor.value?.saving || configurationEditor.value?.saving),
  context: () => JSON.stringify([route.fullPath, collector.value?.id, selectedChannelId.value]),
  hasDraft: hasObjectDraft,
})
provide(workspaceObjectStateKey, objectState.presentation)
provide(workspaceStateConfirmingKey, objectState.confirming)
const diagnosticContext = computed(() => {
  const target = runtime.target.value
  if (!target || target.kind === 'point') return
  const saved = data.savedObject(target.kind, target.id)
  const snapshot = diagnosticState.value.snapshot
  if (!saved || (snapshot && snapshot.id !== target.id)) return
  const object = { ...saved, runtime: snapshot }
  return {
    object, status: objectState.presentation(target.kind, object),
    timestamp: snapshot && snapshot === saved.runtime ? saved.monitoring?.timestamp : snapshot?.metrics?.sampledAt,
  }
})
const channelConfirmOwner = ref('')
const channelPanel = ref<HTMLElement>()
watch([channelPreviewOpen, channelPanel], ([open, panel], _, onCleanup) => {
  if (!open || !panel) return
  // Popover 首次挂载时仍被 v-show 隐藏，等面板参与布局后再交接一次焦点。
  const observer = new ResizeObserver(() => {
    if (!panel.getClientRects().length) return
    observer.disconnect()
    if (channelPreviewOpen.value && channelPanel.value === panel && document.activeElement === channelAnchor.value) {
      panel.querySelector<HTMLButtonElement>('.cw-channel-link')?.focus({ preventScroll: true })
    }
  })
  observer.observe(panel)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
function tabChannelPreview(event: KeyboardEvent) {
  const buttons = channelPanel.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([tabindex="-1"])')
  if (!buttons?.length) return
  if (event.shiftKey && event.target === buttons[0]) {
    event.preventDefault()
    closeChannelPreview()
  } else if (!event.shiftKey && event.target === buttons[buttons.length - 1]) {
    // 返回锚点后由浏览器继续向下一个页头操作移动。
    channelPreviewOpen.value = false
    channelAnchor.value?.focus({ preventScroll: true })
  }
}
function closeChannelPreview() {
  channelPreviewOpen.value = false
  void nextTick(() => channelAnchor.value?.focus({ preventScroll: true }))
}
function prepareChannelConfirm() { channelConfirmOwner.value = collector.value?.id || '' }
watch(objectState.confirming, value => {
  if (value) channelPreviewOpen.value = false
  else if (channelConfirmOwner.value) {
    const owner = channelConfirmOwner.value
    channelConfirmOwner.value = ''
    if (collector.value?.id === owner) void nextTick(() => channelAnchor.value?.focus({ preventScroll: true }))
  }
})
const channelStateAction = computed(() => {
  const parent = channel.value, owner = collector.value
  if (!parent || !owner) return
  return objectState.action('channel', parent.id, () => channel.value?.id === parent.id && collector.value?.id === owner.id)
})
const editorStateAction = computed(() => {
  const target = objectTarget.value
  if (!target || !objectForm.value) return
  return objectState.action(target.kind, target.object.id, () => objectTarget.value === target && !!objectForm.value)
})
const headingStateAction = computed(() => {
  const object = headingObject.value
  if (!object) return
  const kind = collector.value ? 'collector' : 'channel'
  return objectState.action(kind, object.id, () => headingObject.value?.id === object.id)
})
function openSettings(kind:'channel'|'collector',event:MouseEvent) {
  const object=kind === 'collector' ? collector.value : channel.value,anchor=kind === 'channel' && collector.value ? channelAnchor.value : headingAnchor.value
  if(!object || !anchor)return
  if(objectForm.value === kind && objectValue.value?.id === object.id)editObject()
  else editObject({kind,object,anchor,trigger:kind === 'channel' && collector.value ? anchor : event.currentTarget as HTMLElement,surface:kind === 'channel' && collector.value ? 'channel' : 'header'})
}
const mountedEditor = shallowRef<CollectorObject>()
const editingSummary = computed(() => data.pointsById.value.get(editingId.value))
watch(() => collector.value?.id, () => { mountedEditor.value=undefined;channelPreviewOpen.value=false })
watch(() => channel.value?.id, () => { channelPreviewOpen.value = false })
const { state: selection, busy: batchBusy } = batch
const listReading = computed(() => data.trialState.value.scope === 'list' && data.trialState.value.running)
const { t } = useI18n()
watch([() => route.path, () => collector.value?.id, data.selectedPointId], () => data.cancelPointLocation('anchor'), {flush:'sync'})
onScopeDispose(() => data.cancelPointLocation('anchor'))
const { favorites } = data
function toggleFavorite(id: string) {
  try {
    data.togglePointFavorite(id)
  } catch {
    onlyMessage(t('collectorList.favoriteSaveFailed'), 'error')
  }
}
// 工作台只定位一次。等目录排序和虚拟列表就绪，避免后续刷新把用户拉回原点位。
watch([() => route.query.pointId, initializing, pointLoading, ordering, pointCollection, data.pointQuery, data.pointPageLoading, data.pointPageError], async ([id], _previous, onCleanup) => {
  if (route.path !== workspacePath || route.query.scopeType !== 'collector' || typeof id !== 'string' || !id) return
  if (initializing.value || pointLoading.value || ordering.value || error.value || (data.ordinaryPoints.value && (!data.pointQuery.value || data.pointPageLoading.value || data.pointPageError.value))) return
  if (!collector.value) {
    onlyMessage(t('collectorPointLookup.notFound'), 'warning')
    return
  }
  if (collector.value.id !== route.query.scopeId || !pointCollection.value) return
  const owner = collector.value.id
  let pending = true
  onCleanup(() => { if (pending && data.ordinaryPoints.value) data.cancelPointLocation(); pending = false })
  try {
    const result = data.ordinaryPoints.value ? await data.locatePoint(owner, id) : 'found'
    if (!pending || result === 'cancelled' || route.path !== workspacePath || route.query.pointId !== id || collector.value?.id !== owner) return
    pending = false
    if (result === 'notFound') {
      onlyMessage(t('collectorPointLookup.notFound'), 'warning')
      void router.replace({ path: workspacePath, query: { ...route.query, pointId: undefined } })
      return
    }
    await nextTick()
    if (route.path !== workspacePath || route.query.pointId !== id || collector.value?.id !== owner || !pointCollection.value) return
    if (!await pointCollection.value.reveal(id)) { onlyMessage(t('collectorPointLookup.notFound'), 'warning'); return }
    void router.replace({ path: workspacePath, query: { ...route.query, pointId: undefined } })
  } catch (cause) {
    if (pending) onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error')
    pending = false
  }
}, { flush: 'post' })
const pendingWrite = ref(''),
  writeTarget = shallowRef<PointRow>()
let writeRequest: AbortController | undefined
function closePointWrite() {
  writeRequest?.abort()
  writeRequest = undefined
  pendingWrite.value = ''
  writeTarget.value = undefined
}
watch([() => collector.value?.id, selectedChannelId], closePointWrite)
onScopeDispose(closePointWrite)
async function readPoint(point: PointRow) {
  const owner = data.pointOwner(point.id)
  if (!owner) return
  const trial = await data.pointTrial.readPoint(owner.id, point.id)
  if (!trial || trial.cancelled) return
  if (trial.error) onlyMessage(trial.error, 'error')
  else if (!trial.completed) onlyMessage(t('collectorTrial.single.partial'), 'warning')
}
async function openPointWrite(point: PointRow) {
  const current = data.pointOwner(point.id)
  if (!current || pendingWrite.value || writeTarget.value) return
  // 目录只有访问模式；点击写入时才读取该点已应用的协议和数据类型，不打开配置编辑器。
  const request = (writeRequest = new AbortController())
  pendingWrite.value = point.id
  try {
    const response = await loadWorkspacePoint(current.id, point.id, request.signal)
    if (request.signal.aborted) return
    if (!response.success || !response.result?.[0]) throw Error(response.message || t('collectorWorkspace.loadFailed'))
    writeTarget.value = response.result[0]
  } catch (cause) {
    if (!request.signal.aborted)
      onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error')
  } finally {
    if (writeRequest === request) {
      pendingWrite.value = ''
      writeRequest = undefined
    }
  }
}
const pointFiltered = computed(() => !!(data.pointMatch.value || pointState.value))
const emptyPointFiltered = computed(() => !!pointFiltered.value && (data.ordinaryPoints.value || !!points.value.length))
const collectorFiltered = computed(() => !!(data.collectorMatch.value || collectorState.value))
const savedPointCount = computed(() => points.value.length - data.unsavedPoints.value.filter(point => point.collectorId === collector.value?.id).length)
const pointCountLabel = computed(() => {
  const total = data.ordinaryPoints.value ? data.pointScopeTotal.value ?? '—' : savedPointCount.value
  const matched = data.ordinaryPoints.value ? data.pointTotal.value ?? '—' : selection.value.total
  return pointFiltered.value
    ? t('collectorNavigation.filteredPoints', { count: matched, total })
    : t('collectorWorkspace.pointCount', { count: total })
})
const batchLabelKey = computed(() => selection.value.keys.length ? 'collectorBatch.editSelected'
  : pointFiltered.value ? 'collectorBatch.editFiltered' : 'collectorBatch.editAll')
const batchEntryLabel = computed(() => t(batchLabelKey.value, { count: selection.value.keys.length ? (data.ordinaryPoints.value ? batch.selectedTargets.value.length : selection.value.keys.length) : (data.ordinaryPoints.value ? data.pointTotal.value ?? '—' : filteredPoints.value.length) }))
const pointTools = ref<InstanceType<typeof WorkspacePointTools>>()
const collectImport = ref<InstanceType<typeof CollectImport>>()
const pendingDraftLocation = shallowRef<{ id: string; owner: string; scope: string }>()
async function locateDraft(id: string) {
  if (saving.value || !draft.hasPointDraft(id)) return
  const owner = draft.pointDraft(id)?.collectorId || data.pointOwner(id)?.id
  if (!filteredPoints.value.some(point => point.id === id)) {
    closePoint(false)
    clearListFilters()
    await nextTick()
  }
  if (data.ordinaryPoints.value && owner) {
    pendingDraftLocation.value = { id, owner, scope: collector.value?.id || '' }
    return
  }
  if (await pointCollection.value?.reveal(id) && editingId.value !== id) selectPoint(id)
}
watch([pendingDraftLocation, pointLoading, ordering, pointCollection, data.pointQuery, data.pointPageLoading, data.pointPageError], async ([pending], _previous, onCleanup) => {
  if (!pending || pointLoading.value || ordering.value || (data.ordinaryPoints.value && data.pointPageLoading.value) || !pointCollection.value) return
  if ((collector.value?.id || '') !== pending.scope || !pointScope.value) { pendingDraftLocation.value=undefined;return }
  if (data.ordinaryPoints.value && !data.pointQuery.value) return
  if (error.value || (data.ordinaryPoints.value && data.pointPageError.value)) {
    onlyMessage(error.value || data.pointPageError.value, 'error');pendingDraftLocation.value=undefined;return
  }
  let active = true
  onCleanup(() => { if (active && data.ordinaryPoints.value) data.cancelPointLocation(); active = false })
  try {
    const result = data.ordinaryPoints.value ? await data.locatePoint(pending.owner, pending.id) : 'found'
    if (!active) return
    if (result === 'cancelled') { active=false;pendingDraftLocation.value=undefined;return }
    active = false
    if (result === 'notFound') onlyMessage(t('collectorPointLookup.notFound'), 'warning')
    else {
      await nextTick()
      if (pendingDraftLocation.value !== pending || (collector.value?.id || '') !== pending.scope) return
      if (await pointCollection.value?.reveal(pending.id) && editingId.value !== pending.id) selectPoint(pending.id)
    }
    if (pendingDraftLocation.value === pending) pendingDraftLocation.value=undefined
  } catch (cause) {
    if (active) { onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error');pendingDraftLocation.value=undefined }
    active = false
  }
}, { flush: 'post' })
function clearListFilters() {
  if(pointScope.value) { pointSearch.value=[];pointState.value='';data.filterPoints() }
  else { search.value=[];collectorState.value='';data.filterCollectors() }
}
const batchEditor = usePointBatchEditor(collector, points, computed(() => pointTools.value?.batchAdapter), data.refreshPointsAfterWrite)
const batchHeading = ref<HTMLElement>(), batchTools = ref<HTMLElement>()
let pointScroll = 0, pointScrollCollector = '', pointPosition:ReturnType<InstanceType<typeof PointCollection>['getPosition']> | undefined
let pointPositionOwner = ''
const pendingPointRestore = shallowRef<{ position: NonNullable<typeof pointPosition>; owner: string; scope: string; scroll: number }>()
type PointAction = 'add' | 'batch' | 'import' | 'diagnose'
const choosingAction = ref<PointAction>()
const actionCollector = ref<string>()
type BatchTarget = Awaited<ReturnType<typeof batch.resolveBatchTargets>>[number]
const ordinaryBatchContext = shallowRef<{ query: NonNullable<typeof data.pointQuery.value>; keys: string[]; targets: BatchTarget[] }>()
const actionTitle = computed(() => {
  if (choosingAction.value === 'batch') return batchEntryLabel.value
  if (choosingAction.value === 'diagnose') return t('collectorWorkspace.diagnostics')
  return t(choosingAction.value === 'add' ? 'collectorWorkspace.newPoint' : 'Point.index.400149-2')
})
const batchIds = computed(() => selection.value.keys.length ? selection.value.keys
  : (data.ordinaryPoints.value ? points.value : filteredPoints.value).filter(point => !point.id.startsWith('_new:')).map(point => point.id))
const actionOptions = computed(() => {
  const counts = new Map<string, number>()
  if (choosingAction.value === 'batch') {
    if (data.ordinaryPoints.value && ordinaryBatchContext.value) {
      for (const point of ordinaryBatchContext.value.targets) {
        if (point.collectorId) counts.set(point.collectorId, (counts.get(point.collectorId) || 0) + 1)
      }
    } else {
      for (const id of batchIds.value) {
        const owner = data.pointsById.value.get(id)?.collectorId
        if (owner) counts.set(owner, (counts.get(owner) || 0) + 1)
      }
    }
  }
  return collectors.value.filter(item => !counts.size || counts.has(item.id)).map(item => ({
    value: item.id,
    label: [item.name, item.channelName, item.id, counts.has(item.id)
      ? t('collectorWorkspace.pointCount', { count: counts.get(item.id) }) : ''].filter(Boolean).join(' · '),
  }))
})
async function pointAction(action: PointAction) {
  if (objectStateBusy.value && action !== 'diagnose') return
  if (action === 'batch' && data.ordinaryPoints.value) {
    if (batchBusy.value || saving.value || draft.hasCurrentChanges.value) return
    const query=data.pointQuery.value, owner=collector.value?.id, keys=[...selection.value.keys]
    if (!query) return
    if (keys.length && batch.selectedTargets.value.length !== keys.length) { onlyMessage(t('collectorWorkspace.loadFailed'),'error');return }
    try {
      const targets=await batch.resolveBatchTargets()
      if (data.pointQuery.value !== query || collector.value?.id !== owner || !data.ordinaryPoints.value || keys.length !== selection.value.keys.length || keys.some((id,index)=>id !== selection.value.keys[index])) return
      if (owner) {
        if (targets.some(point=>point.collectorId !== owner)) throw new Error(t('collectorWorkspace.loadFailed'))
        await enterBatch(targets.map(point=>point.id),t(batchLabelKey.value,{count:targets.length}))
      } else {
        ordinaryBatchContext.value={query,keys,targets}
        choosingAction.value=action
        actionCollector.value=actionOptions.value.length === 1 ? actionOptions.value[0].value : undefined
      }
    } catch(cause) {
      if (data.pointQuery.value === query) onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error')
    }
    return
  }
  if (!collector.value) {
    choosingAction.value = action
    actionCollector.value = actionOptions.value.length === 1 ? actionOptions.value[0].value : undefined
    return
  }
  if (action === 'add') addPoint()
  else if (action === 'import') pointTools.value?.importPoints()
  else if (action === 'diagnose') diagnose('collector', collector.value)
  else void enterBatch(batchIds.value, batchEntryLabel.value)
}
function cancelPointAction() { choosingAction.value=undefined;ordinaryBatchContext.value=undefined }
// 进入选定采集器后执行操作，批量编辑只带入该采集器下已筛选或勾选的点位。
const pendingAction = shallowRef<{ owner: string; action: PointAction; ids: string[]; label: string }>()
async function confirmPointAction() {
  const owner = collectors.value.find(item => item.id === actionCollector.value)
  const action = choosingAction.value
  if (!owner || !action || (objectStateBusy.value && action !== 'diagnose')) return
  const context=ordinaryBatchContext.value
  if (action === 'batch' && (context || data.ordinaryPoints.value) && (!context || !data.ordinaryPoints.value || data.pointQuery.value !== context.query || context.keys.length !== selection.value.keys.length || context.keys.some((id,index)=>id !== selection.value.keys[index]))) {
    cancelPointAction();onlyMessage(t('collectorWorkspace.loadFailed'),'error');return
  }
  const ids = action !== 'batch' ? [] : context && data.ordinaryPoints.value
    ? context.targets.filter(point=>point.collectorId === owner.id).map(point=>point.id)
    : batchIds.value.filter(id => data.pointsById.value.get(id)?.collectorId === owner.id)
  if (action === 'batch' && context && context.targets.length && !ids.length) { cancelPointAction();onlyMessage(t('collectorWorkspace.loadFailed'),'error');return }
  const label = t(batchLabelKey.value, { count: ids.length })
  cancelPointAction()
  await select(owner)
  if (collector.value?.id === owner.id) pendingAction.value = { owner: owner.id, action, ids, label }
}
watch([pendingAction, () => collector.value?.id, pointLoading, ordering], () => {
  const pending = pendingAction.value
  if (!pending || pointLoading.value || ordering.value) return
  pendingAction.value = undefined
  if (route.path !== workspacePath || collector.value?.id !== pending.owner || error.value || (data.ordinaryPoints.value && data.pointPageError.value)) return
  if (pending.action === 'batch') void enterBatch(pending.ids, pending.label)
  else pointAction(pending.action)
}, { flush: 'post' })
async function enterBatch(ids: string[], scope: string) {
  if (objectStateBusy.value || draft.hasCurrentChanges.value || batchBusy.value || saving.value) return
  const ordinary=data.ordinaryPoints.value
  pointScroll = content.value?.scrollTop || 0
  pointPosition = pointCollection.value?.getPosition()
  pointScrollCollector = collector.value?.id || ''
  pointPositionOwner = pointPosition?.id ? data.pointsById.value.get(pointPosition.id)?.collectorId || pointScrollCollector : ''
  closePoint(); closeDiagnostic(); objectForm.value = undefined
  const ownerPoints = points.value.filter(point => point.collectorId === collector.value?.id && !point.id.startsWith('_new:'))
  const completeDirectory = !ordinary && !pointLoading.value && !error.value && collector.value && data.pointScopeTotal.value === ownerPoints.length
    ? ownerPoints : undefined
  await batchEditor.start(ids,scope,completeDirectory)
  if (ordinary && !batchEditor.open.value) return
  if (ordinary && !batchEditor.ready.value) {
    onlyMessage(batchEditor.error.value || t('collectorWorkspace.loadFailed'),'error')
    if (!batchEditor.rows.value.length) { batchEditor.close(); return }
  }
  batch.clear(); data.setVisiblePoints([])
}
watch(batchEditor.open, async open => {
  if (open) return
  await nextTick()
  const position=pointPosition, owner=pointPositionOwner, scope=pointScrollCollector
  if (!content.value || (collector.value?.id || '') !== scope) return
  if (data.ordinaryPoints.value && position?.id && owner) { pendingPointRestore.value={position,owner,scope,scroll:pointScroll};return }
  content.value.scrollTop=pointScroll
  if(position)await pointCollection.value?.restorePosition(position)
})
watch([pendingPointRestore, pointLoading, ordering, pointCollection, data.pointQuery, data.pointPageLoading, data.pointPageError], async ([pending], _previous, onCleanup) => {
  if (!pending || pointLoading.value || ordering.value || (data.ordinaryPoints.value && data.pointPageLoading.value) || !pointCollection.value) return
  if ((collector.value?.id || '') !== pending.scope || batchEditor.open.value) { pendingPointRestore.value=undefined;return }
  if (data.ordinaryPoints.value && !data.pointQuery.value) return
  if (error.value || data.pointPageError.value) { onlyMessage(error.value || data.pointPageError.value, 'error');pendingPointRestore.value=undefined;return }
  let active=true
  onCleanup(()=>{if(active && data.ordinaryPoints.value)data.cancelPointLocation('anchor');active=false})
  try {
    const result=data.ordinaryPoints.value ? await data.locatePoint(pending.owner,pending.position.id!,'anchor') : 'found'
    if (!active) return
    if (result === 'cancelled') { active=false;pendingPointRestore.value=undefined;return }
    active=false
    if (result === 'notFound') onlyMessage(t('collectorPointLookup.notFound'), 'warning')
    else {
      await nextTick()
      if (pendingPointRestore.value !== pending || (collector.value?.id || '') !== pending.scope || batchEditor.open.value) return
      if(content.value)content.value.scrollTop=pending.scroll
      await pointCollection.value?.restorePosition(pending.position)
    }
    if(pendingPointRestore.value === pending)pendingPointRestore.value=undefined
  } catch(cause) {
    if(active){onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error');pendingPointRestore.value=undefined}
    active=false
  }
}, {flush:'post'})
const moreOpen = ref(false)
const moreTrigger = ref<HTMLButtonElement>(), moreActions = ref<HTMLElement>()
// 浮层挂载在页面末尾；Tab 从入口进入首个可用操作，Shift+Tab 返回入口。
function focusMore(event: KeyboardEvent) {
  if (!moreOpen.value) return
  const first = moreActions.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')
  if (event.shiftKey && event.target === first) { event.preventDefault(); moreTrigger.value?.focus({ preventScroll: true }) }
  else if (!event.shiftKey && event.currentTarget === moreTrigger.value && first) { event.preventDefault(); first.focus({ preventScroll: true }) }
}
function closeMore() { moreOpen.value = false; moreTrigger.value?.focus({ preventScroll: true }) }
const objectDeleteAction = computed(() => {
  const object = headingObject.value
  if (!object) return

  const getActions = collector.value ? getCollectorActions : getChannelActions
  return getActions({ id: object.id, state: { value: stateValue(object.state) } }, refresh).find(action => action.key === 'delete')
})
const sortOptions = computed(() => [
  { value: 'favorite', label: t('collectorList.favoriteFirst'), icon: 'StarOutlined', description: t('collectorList.favoriteHint') },
  { value: 'attention', label: t('collectorList.attentionFirst'), icon: 'WarningOutlined', description: t('collectorList.attentionHint') },
  { value: 'duration', label: t('collectorList.slowestFirst'), icon: 'FieldTimeOutlined', description: t('collectorList.slowestHint') },
  { value: 'gap', label: t('collectorList.gapFirst'), icon: 'HistoryOutlined', description: t('collectorList.gapHint') },
  { value: 'filtered', label: t('collectorList.filteredFirst'), icon: 'FilterOutlined', description: t('collectorList.filteredHint') },
  { value: 'newest', label: t('collectorList.newest'), icon: 'ClockCircleOutlined', description: t('collectorList.newestHint') },
  { value: 'name', label: t('collectorList.byName'), icon: 'SortAscendingOutlined', description: t('collectorList.nameHint') },
  { value: 'pointKey', label: t('collectorList.byKey'), icon: 'NumberOutlined', description: t('collectorList.keyHint') },
])
const stateOptions = computed(() => [
  {value:'', label:t('collectorWorkspace.allStates'), icon:'AppstoreOutlined', description:t('collectorList.allHint')},
  {value:'attention', label:t('collectorList.needsAttention'), icon:'WarningOutlined', description:t('collectorList.attentionHint')},
  {value:'running', label:t('collectorRuntime.states.running'), icon:'CheckCircleOutlined', description:t('collectorList.runningHint')},
  {value:'protection', label:t('collectorList.protected'), icon:'SafetyOutlined', description:t('collectorList.protectedHint')},
  {value:'unavailable', label:t('collectorWorkspace.unavailable'), icon:'QuestionCircleOutlined', description:t('collectorList.unavailableHint')},
  {value:'enabled', label:t('collectorWorkspace.enabled'), icon:'PlayCircleOutlined', description:t('collectorList.enabledHint')},
  {value:'disabled', label:t('collectorWorkspace.disabled'), icon:'PauseCircleOutlined', description:t('collectorList.disabledHint')},
].map(option=>({...option,count:data.stateCounts.value[option.value]})))
const { model, dirty, saving, error: draftError, revision, currentDrafts } = draft
async function applyPointDraft(validate: () => Promise<unknown>, isCurrent?: () => boolean) {
  if (objectStateBusy.value) return
  const position=pointCollection.value?.getPosition(), oldId=data.selectedPointId.value
  const owner=position?.id ? data.pointsById.value.get(position.id)?.collectorId || collector.value?.id : undefined
  const scope=collector.value?.id || ''
  await draft.apply(validate,isCurrent)
  if (!data.ordinaryPoints.value || !position?.id || !owner || draft.error.value || draft.dirty.value || (collector.value?.id || '') !== scope || data.pointLoading.value || data.pointPageLoading.value || data.pointPageError.value) return
  const id=position.id === oldId ? data.selectedPointId.value : position.id
  if (!id) return
  const query=data.pointQuery.value, selected=data.selectedPointId.value
  if (!query || route.path !== workspacePath) return
  try {
    const result=await data.locatePoint(owner,id,'anchor')
    if (result === 'cancelled' || (collector.value?.id || '') !== scope || data.pointQuery.value !== query || data.selectedPointId.value !== selected || route.path !== workspacePath) return
    if (result === 'notFound') { onlyMessage(t('collectorPointLookup.notFound'), 'warning');return }
    await nextTick()
    if ((collector.value?.id || '') === scope && data.pointQuery.value === query && data.selectedPointId.value === selected && route.path === workspacePath) await pointCollection.value?.restorePosition({...position,id})
  } catch (cause) { onlyMessage(cause instanceof Error ? cause.message : t('collectorWorkspace.loadFailed'), 'error') }
}
const pointStateAction = computed(() => {
  const point = model.value
  if (!point || point.id.startsWith('_new:')) return
  const state = stateValue(point.state)
  return state === 'enabled' ? 'disable' : state === 'disabled' ? 'enable' : undefined
})
const pointDeleteAction = computed(() => {
  const point = model.value
  if (!point || point.id.startsWith('_new:')) return

  const { id, collectorId } = point
  return getPointActions({ id }, async () => {
    if (editingId.value === id) closePoint(false)
    if (diagnosticId.value === id) closeDiagnostic()
    onlyMessage(t('Point.index.400149-14'))
    if (data.pointOwner(id)?.id === collectorId) await data.refreshPointsAfterWrite()
  }).find(action => action.key === 'delete')
})
async function onCollectionCreated(value: CollectorObject) { setupProvider.value = undefined; configurationEditor.value = undefined; await refresh(); select(value) }
</script>

<style scoped>
.cw-favorite { flex: none; color: var(--cw-sub); }
.cw-favorite[aria-pressed="true"] { color: var(--jet-theme-warning); }
</style>
