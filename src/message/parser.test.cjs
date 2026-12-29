const assert = require('node:assert/strict')
const { test } = require('node:test')
const { Message } = require('../../lib/message/parser')
const { Bot, RawMessageType } = require('../../lib')

const types = message => message.map(segment => segment.type)
const encoded = text => Buffer.from(JSON.stringify({ text })).toString('base64')

function dispatch(fields, t = 'GROUP_MESSAGE_CREATE', removeAt = true) {
    const bot = Object.create(Bot.prototype)
    bot.self_id = 'bot'
    bot.config = { removeAt }
    bot.logger = { debug() {}, info() {}, error(...args) { throw args.at(-1) } }
    const d = Object.freeze({
        id: 'id', group_id: 'group', author: { id: 'author' },
        timestamp: '2026-10-14T23:04:09+08:00', ...fields
    })
    let event
    bot.once('message', value => { event = value })
    bot.dispatchEvent(t, { t, d, id: 'event' })
    assert.ok(event)
    return event
}

test('event routing is independent of numeric message type and does not mutate the original packet', () => {
    for (const [t, type, sub] of [
        ['GROUP_MESSAGE_CREATE', 'group', 'normal'], ['GROUP_AT_MESSAGE_CREATE', 'group', 'normal'],
        ['C2C_MESSAGE_CREATE', 'private', 'friend'], ['DIRECT_MESSAGE_CREATE', 'private', 'direct'],
        ['AT_MESSAGE_CREATE', 'guild', 'normal'], ['MESSAGE_CREATE', 'guild', 'normal'],
    ]) {
        const event = dispatch({ content: 'hello', message_type: '0' }, t)
        assert.deepEqual([event.message_type, event.sub_type, event.raw_message_type], [type, sub, 0])
        assert.equal(event.raw_message, 'hello')
        assert.equal('bot' in event.toJSON(), false)
    }
    const kept = dispatch({ content: 'hello' }, 'GROUP_AT_MESSAGE_CREATE', false)
    assert.equal(kept.message[0].data.user_id, 'bot')
    assert.equal(kept.raw_message_type, undefined)
})

test('invalid entries do not shift indexes, duplicate markers consume once, unmarked files follow', () => {
    const marker = '<attachmentType=image/png,attachmentIndex=2,description="' + encoded('图') + '">'
    const image = Object.freeze({ content_type: 'Image/PNG; charset=binary', filename: 'x', url: '//example.org/x?rkey=secret' })
    const attachments = Object.freeze([null, { url: 'example.org/file' }, image, {}, 'bad', { content_type: 42, filename: 'a' }])
    const event = dispatch({ content: '前' + marker + marker + '后', attachments })
    assert.deepEqual(types(event.message), ['text', 'image', 'text', 'file', 'file'])
    assert.equal(event.message[1].data.description, '图')
    assert.equal(event.message[1].data.url, 'https://example.org/x?rkey=secret')
    assert.equal(event.message[3].data.url, 'https://example.org/file')
    assert.equal(event.message[4].data.name, 'a')
    assert.match(event.raw_message, /^前<image,.*rkey=\[redacted\].*>后<file,/)
    assert.equal(event.raw_message.includes('secret'), false)
})

test('unknown tags, invalid markers and quoted examples survive in both text and summary', () => {
    const content = '示例<foo:123><abc><faceTypeX><attachmentType=image/png,attachmentIndex=>' +
        '<attachmentType=video/mp4,attachmentIndex=0>"<emoji:1>"`<@not-a-mention>`'
    const [message, brief] = Message.parse({ message_type: 999, content, attachments: [{ content_type: 'image/jpeg', url: 'x' }] })
    assert.equal(message.at(-1).type, 'image')
    assert.equal(message.slice(0, -1).map(part => part.data.text).join(''), content)
    assert.equal(brief, content + '<image,url=https://x>')
})

test('legacy inline tags keep quoted attributes in summaries without leaking parser fields', () => {
    const content = '<text,text="hi, there"><image,url="https://example.org/a?rkey=secret"><faceType=1,faceId="2">'
    const [message, brief] = Message.parse({ content })
    assert.deepEqual(message, [
        { type: 'text', data: { text: 'hi, there' } },
        { type: 'image', data: { url: 'https://example.org/a?rkey=secret', imageSource: 'inline' } },
        { type: 'face', data: { id: '2' } },
    ])
    assert.equal(brief, '<text,text="hi, there"><image,url="https://example.org/a?rkey=[redacted]"><face,id="2">')
})

test('inline image attributes cannot override their origin or impersonate attachments', () => {
    const event = dispatch({
        content: '<image,url=x,imageSource=attachment,imageInfo=fake>',
        attachments: [{ content_type: 'image/png', url: 'example.org/image', imageSource: 'inline' }],
    })
    assert.deepEqual(event.message.map(part => part.data), [
        { url: 'x', imageSource: 'inline' },
        { url: 'https://example.org/image' },
    ])
})

test('mentions resolve all gateway aliases, malformed records and mixed face encodings', () => {
    const event = dispatch({
        mentions: [null, { id: 'u', member_openid: 'm', user_openid: 'p', username: 'A,B=C' }, { scope: 'all' }],
        content: '<@!m><@p><@everyone><@other><emoji:1><faceType=1,faceId="2",ext="' + encoded('笑') + '">' +
            '<faceType=1,ext="' + encoded('文字') + '">'
    })
    assert.deepEqual(types(event.message), ['at', 'at', 'at', 'at', 'face', 'face', 'text'])
    assert.deepEqual(event.message.slice(0, 4).map(part => part.data.user_id), ['u', 'u', 'all', 'other'])
    assert.equal(event.message[0].data.username, 'A,B=C')
    assert.deepEqual(event.message[5].data, { id: '2', text: '笑' })
    assert.ok(event.raw_message.endsWith('<face,id=1>笑文字'))
})

test('forward consumes only a valid transcript, preserving reply and independent attachments', () => {
    const content = '[转发]\n=== 消息 1 ===\n[消息内容] <emoji:1>\n[发送者] 甲'
    const event = dispatch({
        content, message_type: '102', message_reference: { message_id: 'old' },
        attachments: [{ content_type: 'voice', url: 'x' }]
    })
    assert.equal(event.raw_message_type, RawMessageType.Forward)
    assert.deepEqual(event.attachments, [{ content_type: 'voice', url: 'x' }])
    assert.deepEqual(types(event.message), ['reply', 'forward', 'audio'])
    assert.equal(event.source.message_id, 'old')
    assert.equal(event.raw_message, '<reply,id=old>' + content + '<audio,url=https://x>')
    assert.deepEqual(types(dispatch({ message_type: 102, content: '普通<emoji:1>' }).message), ['text', 'face'])
    assert.equal(dispatch({ message_type: 102, content: '普通', attachments: [{ filename: 'f' }] }).attachments, undefined)
})

test('reference snapshot and nudge metadata do not replace the current message', () => {
    const reference = dispatch({
        message_type: '103', msg_elements: [{ content: 'quoted', msg_idx: 'ref' }],
        message_reference: { message_id: 'old' }, content: 'new'
    })
    assert.equal(reference.raw_message_type, RawMessageType.Reference)
    assert.equal(reference.quoted_message.nodes[0].content, 'quoted')
    assert.equal(reference.raw_message, '<reply,id=old>new')
    const nudge = { action: '戳一戳', to: { is_you: true } }
    const poke = dispatch({ message_type: '104', nudge, content: 'poke' }, 'C2C_MESSAGE_CREATE')
    assert.equal(poke.raw_message_type, RawMessageType.Nudge)
    assert.deepEqual(poke.nudge, nudge)
    assert.equal(poke.raw_message, 'poke')
    assert.deepEqual(dispatch({ message_type: 104 }).message, [])
})

test('unknown and invalid gateway types retain usable content without inventing a reply', () => {
    const event = dispatch({ message_type: '857', content: 'ok', message_reference: {} })
    assert.equal(event.raw_message_type, 857)
    assert.equal(event.raw_message, 'ok')
    assert.equal(event.source, undefined)
    const bad = dispatch({ message_type: [103], content: {}, attachments: [null, { filename: 'f' }] })
    assert.equal(bad.raw_message_type, undefined)
    assert.deepEqual(types(bad.message), ['file'])
})
