/** @author ddj 2026年11月27号 技能本地服务的素材操作入口，不依赖宿主插件。 */
import { startScan, scanState, pendingBatch, saveFeatures, searchAssets, collectionDraft } from './asset-cache.mjs'
import { visionModels, detectNeeds, labelAsset, cancelVision, testVision } from './asset-vision.mjs'
import { visionConfig, saveVision } from './asset-settings.mjs'
import { fetchVisionModels } from './asset-models.mjs'
export { needsOf, validateNeeds, readLabel, saveLabel, labelPreview } from './asset-cache.mjs'
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} owner 页面归属 @param {object} request 请求 @returns {Promise<unknown>} 操作结果 */
export async function assetAction(root, owner, request) {
  const payload = request?.payload ?? {}
  switch (request?.action) {
    case 'scan': return startScan(root, owner)
    case 'status': return scanState(root, owner)
    case 'cancel': cancelVision(root, owner); return scanState(root, owner, true)
    case 'cancelVision': return { cancelled: cancelVision(root, owner) }
    case 'pending': return pendingBatch(root, payload.cursor)
    case 'features': return { saved: await saveFeatures(root, payload.records) }
    case 'search': return searchAssets(root, payload)
    case 'draft': return collectionDraft(root, owner, payload.draft)
    case 'models': return visionModels(root)
    case 'vision-config': return visionConfig(root)
    case 'vision-models': return fetchVisionModels(root, payload)
    case 'vision-save': return saveVision(root, payload)
    case 'vision-test': return testVision(root, owner, payload)
    case 'detect': return detectNeeds(root, owner, payload)
    case 'label': return labelAsset(root, owner, payload)
    default: throw new Error('未知素材操作')
  }
}
