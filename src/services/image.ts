import { parseImageFileId, parseImageUrl, QQImageInfo } from '@/message/image'

const MAX_FILES = 2048
const MAX_OBSERVATIONS_PER_FILE = 4

type Observation = { url: string, sourceId?: string }
type ImageRecord = { scope: string, observations: Observation[] }

function imageKey(info: QQImageInfo, scope: string): string {
    return JSON.stringify([scope, info.mediaAppId, info.spec, info.fileId])
}

type LatestKey = { scope: string, sourceId?: string, timestamp: number, value: string }

// 只有实时凭证按场景共享。完整地址、来源消息和撤回仍按原始会话定位。
function keyScope(scope: string): 'group' | 'private' | undefined {
    if (typeof scope !== 'string') return
    if (scope === 'group' || /^group:\S/.test(scope)) return 'group'
    if (scope === 'private' || /^private:\S/.test(scope)) return 'private'
}

/** 每个 Bot 独立维护实时图片凭证和同文件候选地址，不发起网络请求。 */
export class ImageService {
    readonly #files = new Map<string, ImageRecord>()
    readonly #latest = new Map<'group' | 'private', LatestKey>()

    parseUrl(url: string): QQImageInfo | undefined {
        return parseImageUrl(url)
    }

    parseFileId(fileId: string): QQImageInfo | undefined {
        return parseImageFileId(fileId)
    }

    /** 仅登记可信附件。timestamp 为消息时间（毫秒），history 只索引完整地址。 */
    observe(url: string, scope: string, sourceId?: string, options: {
        timestamp?: number, history?: boolean
    } = {}): QQImageInfo | undefined {
        if (typeof scope !== 'string' || !scope.trim()) return
        const info = parseImageUrl(url)
        if (!info) return
        const bucket = keyScope(scope)
        if (bucket && !options.history) {
            const previous = this.#latest.get(bucket)
            const timestamp = Number.isFinite(options.timestamp) ? options.timestamp! : Date.now()
            if (!previous || timestamp >= previous.timestamp) {
                const value = new URL(url).searchParams.get('rkey')!
                this.#latest.set(bucket, { scope, sourceId, timestamp, value })
            }
        }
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

    /** 只替换匹配范围的 rkey。无实时凭证时返回 undefined，便于调用方选用历史候选。 */
    withLatestKey(url: string, scope: string): string | undefined {
        return this.latestImage(url, scope)?.url
    }

    /** 每个 Bot 的群聊、私聊各用一份实时凭证，仅同会话返回来源消息 ID。 */
    latestImage(url: string, scope: string): { url: string, sourceId?: string } | undefined {
        const bucket = keyScope(scope)
        const latest = bucket && this.#latest.get(bucket)
        if (!latest || !parseImageUrl(url)) return
        // 逐项定位，保留 fileid 和其他参数原有的顺序、编码及重复项。
        const start = url.indexOf('?') + 1
        const fields = url.slice(start).split('&')
        // 加前导 & 防止 URLSearchParams 将字段名中的问号当作查询串前缀。
        const index = fields.findIndex(field => field.startsWith('rkey=') ||
            (field.includes('%') && new URLSearchParams('&' + field).has('rkey')))
        if (index < 0) return
        if (new URL(url).searchParams.get('rkey') !== latest.value) {
            fields[index] = fields[index].slice(0, fields[index].indexOf('=') + 1) + latest.value
            url = url.slice(0, start) + fields.join('&')
        }
        return latest.scope === scope && latest.sourceId ? { url, sourceId: latest.sourceId } : { url }
    }

    /** 优先使用实时凭证，未命中时使用同文件候选或原地址。 */
    resolveUrl(url: string, scope: string): string {
        return this.withLatestKey(url, scope) ?? this.#lookup(url, scope)[0]?.url ?? url
    }

    /** 按最近记录优先列出不同于原地址的候选，未验证网络可用性。 */
    alternatives(url: string, scope: string): string[] {
        const urls = this.#lookup(url, scope).map(item => item.url)
        return [...new Set(urls)].filter(candidate => candidate !== url)
    }

    /** 原消息撤回或删除时移除该消息提供的所有地址。 */
    forget(scope: string, sourceId: string): void {
        for (const [key, latest] of this.#latest) {
            if (latest.scope === scope && latest.sourceId === sourceId) this.#latest.delete(key)
        }
        for (const [key, record] of this.#files) {
            if (record.scope !== scope) continue
            record.observations = record.observations.filter(item => item.sourceId !== sourceId)
            if (!record.observations.length) this.#files.delete(key)
        }
    }

    clear(scope?: string): void {
        if (scope === undefined) {
            this.#latest.clear()
            return this.#files.clear()
        }
        for (const [key, latest] of this.#latest) {
            if (latest.scope === scope) this.#latest.delete(key)
        }
        for (const [key, record] of this.#files) {
            if (record.scope === scope) this.#files.delete(key)
        }
    }
}
