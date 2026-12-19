import { parseImageFileId, parseImageUrl, QQImageInfo } from '@/message/image'

const MAX_FILES = 2048
const MAX_OBSERVATIONS_PER_FILE = 4

type Observation = { url: string, sourceId?: string }
type ImageRecord = { scope: string, observations: Observation[] }

function imageKey(info: QQImageInfo, scope: string): string {
    return JSON.stringify([scope, info.mediaAppId, info.spec, info.fileId])
}

/**
 * 单个机器人收到的同文件下载地址。仅显式记录可信来源，按会话隔离；
 * 不发起请求、不改写 URL、不将一张图片的凭证移给另一张图片。
 */
export class ImageService {
    readonly #files = new Map<string, ImageRecord>()

    parseUrl(url: string): QQImageInfo | undefined {
        return parseImageUrl(url)
    }

    parseFileId(fileId: string): QQImageInfo | undefined {
        return parseImageFileId(fileId)
    }

    /** scope 建议使用带类型的原始会话 ID。传入消息 ID 后可用 forget 撤销该次记录。 */
    observe(url: string, scope: string, sourceId?: string): QQImageInfo | undefined {
        if (typeof scope !== 'string' || !scope.trim()) return
        const info = parseImageUrl(url)
        if (!info) return
        const key = imageKey(info, scope)
        const record = this.#files.get(key) ?? { scope, observations: [] }
        record.observations = record.observations.filter(item => item.url !== url || item.sourceId !== sourceId)
        record.observations.unshift({ url, sourceId })
        if (record.observations.length > MAX_OBSERVATIONS_PER_FILE) record.observations.pop()
        this.#files.delete(key)
        this.#files.set(key, record)
        if (this.#files.size > MAX_FILES) this.#files.delete(this.#files.keys().next().value)
        return info
    }

    #lookup(url: string, scope: string): Observation[] {
        if (typeof scope !== 'string' || !scope.trim()) return []
        const info = parseImageUrl(url)
        if (!info) return []
        return this.#files.get(imageKey(info, scope))?.observations ?? []
    }

    /** 返回最后一次记录的同文件地址。没有记录时保留调用方的地址。 */
    resolveUrl(url: string, scope: string): string {
        return this.#lookup(url, scope)[0]?.url ?? url
    }

    /** 按最近记录优先列出不同于原地址的候选，未验证网络可用性。 */
    alternatives(url: string, scope: string): string[] {
        const urls = this.#lookup(url, scope).map(item => item.url)
        return [...new Set(urls)].filter(candidate => candidate !== url)
    }

    /** 原消息撤回或删除时移除该消息提供的所有地址。 */
    forget(scope: string, sourceId: string): void {
        for (const [key, record] of this.#files) {
            if (record.scope !== scope) continue
            record.observations = record.observations.filter(item => item.sourceId !== sourceId)
            if (!record.observations.length) this.#files.delete(key)
        }
    }

    clear(scope?: string): void {
        if (scope === undefined) return this.#files.clear()
        for (const [key, record] of this.#files) {
            if (record.scope === scope) this.#files.delete(key)
        }
    }
}
