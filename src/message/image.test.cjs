const assert = require('node:assert/strict')
const { test } = require('node:test')
const { Bot, ImageService, parseImageUrl, parseImageFileId, parseReferenceMessage } = require('../../lib')
const { Message } = require('../../lib/message/parser')

// Synthetic QQNT metadata. Both file IDs below describe the same bytes.
const encode = bytes => Buffer.from(bytes).toString('base64url')
function varint(value) {
    const out = []
    let n = BigInt(value)
    while (n >= 128n) {
        out.push(128 | Number(n & 127n))
        n >>= 7n
    }
    return [...out, Number(n)]
}
const bytes = [
    0x12, 20, ...Buffer.alloc(20, 3), 0x18, 42, 0x20, ...varint(1407),
    0x28, ...varint(1797574947170262n), 0x32, 4, ...Buffer.from('prod'),
    0x50, ...varint(2678400), 0x82, 1, 2, 0, 1
]
const fileId = encode(bytes)
const sameImage = encode([8, 1, ...bytes])
const url = (key, file = fileId, app = 1407, spec = 0) =>
    'https://multimedia.nt.qq.com.cn/download?appid=' + app +
    '&fileid=' + file + '&rkey=' + key + '&spec=' + spec
const original = url('original')
const newer = url('newer')
const info = {
    fileId, mediaAppId: 1407, spec: 0, sha1: '03'.repeat(20), size: 42,
    createdAt: 1797574947170, fileTtl: 2678400
}

test('decodes a bounded file ID and returns metadata without the URL or credential', () => {
    assert.deepEqual(parseImageFileId(fileId), info)
    assert.deepEqual(parseImageUrl(original), info)
    assert.deepEqual(parseImageUrl(url('key', fileId, 1407, 198)), { ...info, spec: 198 })
    const offline = encode([0x20, ...varint(1406), 0x39, ...Buffer.alloc(8), 0x45, ...Buffer.alloc(4)])
    assert.equal(parseImageUrl(url('key', offline, 1406)).mediaAppId, 1406)
    assert.deepEqual(new ImageService().parseFileId(fileId), info)
})

test('rejects invalid base64url, truncated fields, duplicate metadata and invalid numbers', () => {
    for (const id of [
        null, '', 'a', fileId + '.', 'A'.repeat(4097), encode([0]),
        encode(bytes.slice(0, -1)), encode([0x20, 0x80]), encode([0x20, ...varint(1403)]),
        encode([...bytes, 0x20, ...varint(1407)]), encode([...bytes, 0x39]),
        encode([0x20, ...varint(1407), 0x18, ...varint(2n ** 60n)]),
        encode([0x12, 20, 0]), encode([0x12, 19, ...Buffer.alloc(19), ...bytes])
    ]) assert.equal(parseImageFileId(id), undefined)
})

test('accepts only valid HTTPS NT image downloads and consistent, unambiguous parameters', () => {
    for (const bad of [
        null, {}, 'invalid', 'https://example.com/', original.replace('https:', 'http:'),
        original.replace('nt.qq.com.cn', 'nt.qq.com.cn.example.org'),
        original.replace('cn/', 'cn:8080/'), original.replace('media.', 'media@multimedia.'),
        original.replace('/download', '/other/../download'), url(''), url('a b'),
        url('key', fileId, 1406), original + '&appid=1407', original + '&fileid=other',
        original + '&rkey=a', original + '&spec=1', original + '#fragment',
        original.replace('&spec=0', ''), url('key', fileId, 1407, '1.5')
    ]) assert.equal(parseImageUrl(bad), undefined)
})

test('ordinary image metadata is derived from the URL and is never copied into the brief', () => {
    const [segments, brief] = Message.parse({
        content: '<attachmentType=image/jpeg,attachmentIndex=0>',
        attachments: [
            { content_type: 'image/jpeg', url: original.slice(8), filename: 'a.jpg', width: 10, height: 20 },
            { content_type: 'image/gif', url: 'https://example.com/other.gif', imageInfo: info },
            { content_type: 'video/mp4', url: original }
        ]
    })
    assert.equal(segments.length, 3)
    assert.deepEqual(segments[0].data, { url: original, width: 10, height: 20, name: 'a.jpg', imageInfo: info })
    assert.equal(segments[1].data.imageInfo, undefined)
    assert.equal(segments[2].data.imageInfo, undefined)
    assert.doesNotMatch(brief, /original|imageInfo|\[object Object\]/)
    const [inline] = Message.parse({ content: '<image,url=' + original + ',imageInfo=spoof>' })
    assert.equal(inline[0].data.imageInfo, undefined)
})

test('nested forwards retain raw URLs and their metadata, without observing text as new credentials', () => {
    const content = [
        '[转发]', '=== 消息 1 ===', '[发送者] A', '[消息类型] 合并转发消息', '[关联消息]',
        '  --- 第1条 ---', '  [发送者] B', '  [附件1] 类型:图片 尺寸:10x20 URL:' + newer
    ].join('\n')
    const service = new ImageService()
    const [segments, brief] = Message.parse.call({ imageService: service }, { message_type: 102, content })
    const forward = segments[0].data
    const attachment = forward.nodes[0].children[0].attachments[0]
    assert.equal(forward.raw, content)
    assert.deepEqual(attachment.imageInfo, info)
    assert.equal(attachment.url, newer)
    assert.doesNotMatch(brief, /newer/)
    assert.equal(service.resolveUrl(original, 'group:g'), original)
})

test('image-only quotes preserve structured, parallel and nested attachments without duplicating text', () => {
    const image = { content_type: 'image/jpeg', url: original, width: 640, height: 360, filename: 'lake.jpg' }
    const parse = (element, parallel = {}) => parseReferenceMessage({
        message_type: 103, msg_elements: [element], parallel_message: { msg_nodes: [parallel] },
    })
    for (const snapshot of [
        parse({ attachments: [image] }),
        parse({ content: '', msg_idx: 'ref', attachments: [image] }),
        parse({ content: '', msg_idx: 'ref' }, { attachments: [image] }),
    ]) {
        assert.equal(snapshot.nodes[0].content, '')
        assert.equal(snapshot.nodes[0].attachments[0].url, original)
        assert.deepEqual(snapshot.nodes[0].attachments[0].imageInfo, info)
    }
    const content = [
        '=== 消息 1 ===', '[消息内容]  111', '[消息类型] 引用消息', '[关联消息]', '--- 第1条 ---',
        '    [消息类型] 引用消息', '    [附件1] 类型:图片 文件名:lake.jpg 尺寸:640x360 大小:44.2KB URL:' + original,
    ].join('\r\n')
    const snapshot = parse({ content }, { content: '111' })
    assert.equal(snapshot.raw, undefined)
    assert.equal(snapshot.nodes.length, 1)
    assert.equal(snapshot.nodes[0].content.trim(), '111')
    const child = snapshot.nodes[0].children[0]
    assert.equal(child.content, '')
    assert.deepEqual(child.attachments[0], { index: 1, type: 'image', raw_type: '图片', file_name: 'lake.jpg',
        width: 640, height: 360, size_text: '44.2KB', url: original, imageInfo: info })
})

test('live attachments rotate only the matching rkey without modifying original data', () => {
    const bot = new Bot({ appid: 'test', mode: 'websocket', intents: [] })
    bot.logger = { info() {}, debug() {}, warn() {} }
    const service = bot.imageService
    const group = 'group:g'
    const other = encode([8, 2, 0x20, ...varint(1407)])
    const privateFile = encode([8, 3, 0x20, ...varint(1406)])
    const target = url('stale', other) + '&other=a%20b&other=2'
    const attachment = url => ({ content_type: 'image/jpeg', url })
    const receive = (id, seconds, fields, event = 'message.group') => bot.processPayload(id, event, {
        id, group_id: 'g', author: { id: 'g' }, content: '',
        timestamp: new Date(1700000000000 + seconds * 1000).toISOString(), ...fields
    })
    const live = receive('first', 1, { attachments: [attachment(original.slice(8))] })
    assert.equal(service.resolveUrl(target, group), target.replace('stale', 'original'))
    receive('quote', 3, { message_type: 103, msg_elements: [{ attachments: [attachment(newer)] }] })
    receive('late', 2, { attachments: [attachment(url('late'))] })
    receive('wrong', 4, { message_scene: { ext: ['ref_msg_idx=right'] },
        msg_elements: [{ msg_idx: 'wrong', attachments: [attachment(url('wrong'))] }] })
    assert.deepEqual(service.latestImage(target, group), { url: target.replace('stale', 'newer'), sourceId: 'quote' })
    receive('text', 4, { content: '<image,url=' + url('inline') + '>', attachments: [{ content_type: 'video/mp4', url: original }] })
    service.observe(url('archive'), group, 'replay', { history: true })
    assert.equal(live.message[0].data.url, original)
    assert.equal(service.resolveUrl(target, group), target.replace('stale', 'newer'))
    const encoded = target.replace('rkey=', '?rkey=ignored&%72key=')
    assert.equal(service.resolveUrl(encoded, group), encoded.replace('stale', 'newer'))
    assert.deepEqual(service.latestImage(target, 'group:other'), { url: target.replace('stale', 'newer') })
    assert.equal(service.resolveUrl(target, 'group'), target.replace('stale', 'newer'))
    assert.equal(service.withLatestKey(target, 'guild:g'), undefined)
    assert.equal(service.withLatestKey(target, 'group:'), undefined)
    assert.equal(service.resolveUrl(target, 'private:g'), target)
    assert.equal(service.withLatestKey(url('old', privateFile, 1406), 'group:b'), url('newer', privateFile, 1406))
    assert.equal(service.withLatestKey(url('old', other, 1407, 198), group), url('newer', other, 1407, 198))
    assert.equal(service.withLatestKey(target + '&rkey=fake', group), undefined)
    receive('private', 5, { attachments: [attachment(url('private'))] }, 'message.private.friend')
    assert.equal(service.resolveUrl(target, 'private:g'), target.replace('stale', 'private'))
    assert.equal(service.resolveUrl(target, 'private:friend2'), target.replace('stale', 'private'))
    assert.equal(service.resolveUrl(target, 'group:b'), target.replace('stale', 'newer'))
    receive('quote', 6, { group_id: 'b', attachments: [attachment(url('rotated'))] })
    receive('delayed', 4, { attachments: [attachment(url('expired'))] })
    service.forget(group, 'quote')
    service.clear(group)
    assert.equal(service.resolveUrl(target, group), target.replace('stale', 'rotated'))
    assert.deepEqual(service.alternatives(original, group), [])
    service.forget('group:b', 'quote')
    assert.equal(service.resolveUrl(target, group), target)
    assert.equal(service.resolveUrl(target, 'private'), target.replace('stale', 'private'))
    service.clear('private:g')
    assert.equal(service.resolveUrl(target, 'private:g'), target)
})

test('a Bot keeps complete alternatives scoped to conversation, file ID and spec', async () => {
    const bot = new Bot({ appid: 'first', mode: 'websocket', intents: [] })
    const another = new Bot({ appid: 'second', mode: 'websocket', intents: [] })
    const service = bot.imageService
    const group = 'group:g'
    assert.equal(service.observe(newer, ''), undefined)
    assert.equal(service.observe('https://example.org/', group), undefined)
    assert.deepEqual(service.parseUrl(newer), info)
    assert.deepEqual(service.observe(newer, group, 'record'), info)
    assert.equal(service.resolveUrl(original, group), newer)
    assert.equal(service.resolveUrl(original, 'private:g'), original)
    assert.equal(another.imageService.resolveUrl(original, group), original)
    assert.deepEqual(service.alternatives(url('key', sameImage), group), [])
    assert.deepEqual(service.alternatives(url('key', fileId, 1407, 1), group), [])
    assert.doesNotMatch(JSON.stringify(service), /newer/)
    bot.sessionManager.stop = async () => {}
    await bot.stop()
    assert.equal(service.withLatestKey(original, group), undefined)
    assert.deepEqual(service.alternatives(original, group), [])
})

test('latest observed wins, repeated sources are deduplicated and recall is scoped', () => {
    const service = new ImageService()
    service.observe(original, 'A', 'id1')
    service.observe(newer, 'A', 'id2')
    service.observe(newer, 'A', 'id3')
    service.observe(newer, 'B', 'id2')
    assert.deepEqual(service.alternatives(url('other'), 'A'), [newer, original])
    service.forget('A', 'id2')
    assert.equal(service.resolveUrl(original, 'A'), newer)
    service.forget('A', 'id3')
    assert.equal(service.resolveUrl(newer, 'A'), original)
    service.clear('A')
    assert.deepEqual(service.alternatives(newer, 'A'), [])
    assert.deepEqual(service.alternatives(original, 'B'), [newer])
    service.clear()
    assert.deepEqual(service.alternatives(original, 'B'), [])
})
