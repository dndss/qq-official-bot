const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseForwardMessage, parseForwardReference } = require('../../lib')
const { Message } = require('../../lib/message/parser')

const quote = '[关联消息]\n--- 第1条 ---\n    [消息内容] 原文\n    [消息类型] 引用消息'

test('102 keeps all 16 nodes, separating a reply from its quoted text', () => {
    const sections = Array.from({ length: 16 }, (_, i) => {
        const n = i + 1
        const text = n === 7 ? '原文' : n === 9 ? '？' : String(n)
        const body = n === 6 ? '[发送者] 甲\n[附件1] 类型:图片 文件名:photo.jpg 尺寸:1080x512 大小:25.3KB URL:https://example.com/photo.jpg'
            : '[消息内容] ' + text + '\n[发送者] 乙' + (n === 9 ? '\n' + quote : '')
        return '=== 消息 ' + n + ' ===\n' + body
    })
    const content = '[聊天记录]\n' + sections.join('\n\n')
    const [parts] = Message.parse({ message_type: 102, content })
    assert.equal(parts[0].type, 'forward')
    const { nodes, raw } = parts[0].data
    assert.equal(raw, content)
    assert.equal(nodes.length, 16)
    assert.equal(nodes[5].attachments[0].width, 1080)
    assert.deepEqual(nodes[8], { index: 9, sender_name: '乙', content: '？', quotes: [{ content: '原文' }] })
    assert.equal(nodes[9].content, '10')
})

test('nested forward retains quoted images, earlier replies and sibling messages', () => {
    const child = '[消息内容] 回应\n[发送者] 甲\n' + quote +
        '\n    [关联消息]\n    --- 第1条 ---\n        [消息类型] 引用消息\n        [附件1] 类型:图片 URL:https://example.org/x.png' +
        '\n--- 第2条 ---\n    [消息内容] 另一条\n    [消息类型] 引用消息'
    const text = '[聊天记录]\n=== 消息 1 ===\n[发送者] 乙\n[消息类型] 合并转发消息\n[关联消息]\n--- 第1条 ---\n' +
        child.replace(/^/gm, '    ') + '\n--- 第2条 ---\n    [消息内容] 下条\n    [发送者] 乙'
    const { children } = parseForwardMessage(text.replaceAll('\n', '\r\n')).nodes[0]
    assert.equal(children.length, 2)
    assert.equal(children[0].quotes[0].children[0].attachments[0].type, 'image')
    assert.equal(children[0].quotes[1].content, '另一条')
    assert.equal(children[1].content, '下条')
})

test('preserves malformed, unrelated and literal quote examples', () => {
    assert.equal(parseForwardReference(quote.replace('引用消息', '其他消息')), undefined)
    assert.equal(parseForwardReference(quote + '\n未知字段'), undefined)
    const literal = '[聊天记录]\n=== 消息 1 ===\n[消息内容] 示例\n' + quote + '\n[发送者] 甲'
    assert.equal(parseForwardMessage(literal).nodes[0].content, '示例\n' + quote)
})
