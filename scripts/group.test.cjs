const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
    Bot, GroupService, GroupJoinRequestNoticeEvent, Intends, ReceiverFactory, ReceiverMode
} = require('../lib')

function createBot(t) {
    const bot = new Bot({
        appid: 'group-test', secret: 'test-secret', mode: ReceiverMode.WEBSOCKET, logLevel: 'off'
    })
    bot.request.defaults.adapter = async () => assert.fail('unexpected HTTP request')
    t.after(async () => {
        await bot.stop()
        bot.sessionManager.connectionManager.destroy()
        ReceiverFactory.clearAll()
    })
    return bot
}

test('join requests return one page and forward the cursor unchanged', async t => {
    const bot = createBot(t)
    assert.ok(bot.groupService instanceof GroupService)
    const page = { list: [{ join_request_id: 'id', member_openid: 'member', bot: false }], next_cursor: 'abc+/=' }
    const last = { list: [], next_cursor: '' }
    const calls = []
    bot.request.defaults.adapter = async config => {
        calls.push([config.method, config.url, config.params])
        return { status: 200, data: calls.length === 1 ? page : last }
    }
    const first = await bot.getGroupJoinRequests('group')
    assert.deepEqual(first, page)
    assert.equal(calls.length, 1)
    const second = await bot.groupService.getJoinRequests('group', { cursor: first.next_cursor, limit: 50 })
    assert.deepEqual(second, last)
    assert.deepEqual(calls, [
        ['get', '/v2/groups/group/join_request_list', {}],
        ['get', '/v2/groups/group/join_request_list', { cursor: 'abc+/=', limit: 50 }]
    ])
})

test('review sends only the selected action and handles an empty response', async t => {
    const bot = createBot(t)
    const calls = []
    bot.request.defaults.adapter = async config => {
        calls.push([config.method, config.url, JSON.parse(config.data)])
        return { status: 200, data: '' }
    }
    const path = '/v2/groups/group/approval_join_request/member'
    const approve = { op: 'approve', join_request_id: 'a' }
    const decline = { op: 'decline', join_request_id: 'b', reject_reason: 'reason', add_to_member_blacklist: false }
    assert.equal(await bot.approveGroupJoinRequest('group', 'member', approve), undefined)
    await bot.groupService.approveJoinRequest('group', 'member', decline)
    await bot.approveGroupJoinRequest('group', 'member', { op: 'decline' })
    assert.deepEqual(calls, [
        ['post', path, approve], ['post', path, decline], ['post', path, { op: 'decline' }]
    ])
})

test('invalid pagination and review options fail before any HTTP call', async () => {
    const service = new GroupService({ get: assert.fail, post: assert.fail })
    for (const limit of [0, 51, 1.5]) {
        await assert.rejects(service.getJoinRequests('group', { limit }), RangeError)
    }
    await assert.rejects(service.getJoinRequests('group', { cursor: 123 }), TypeError)
    await assert.rejects(service.getJoinRequests(' '), TypeError)
    await assert.rejects(service.approveJoinRequest('group', '', { op: 'approve' }), TypeError)
    for (const options of [
        { op: 'invalid' }, { op: 'approve', join_request_id: ' ' },
        { op: 'approve', reject_reason: 'reason' }, { op: 'approve', add_to_member_blacklist: true },
        { op: 'decline', add_to_member_blacklist: 'false' }
    ]) {
        await assert.rejects(service.approveJoinRequest('group', 'member', options), TypeError)
    }
})

test('review errors propagate without retrying', async () => {
    const error = Object.assign(new Error('denied'), { err_code: 11253 })
    let calls = 0
    const service = new GroupService({ post: async () => { calls++; throw error } })
    await assert.rejects(service.approveJoinRequest('g', 'm', { op: 'approve' }), e => e === error)
    assert.equal(calls, 1)
})

test('old and new group member intent names select the same bit', t => {
    const bot = createBot(t)
    assert.equal(Intends[1 << 24], 'GROUP_MEMBER')
    for (const intents of [['GROUP_MEMBER'], ['GROUP_MEMBER_EVENT'], ['GROUP_MEMBER', 'GROUP_MEMBER_EVENT']]) {
        bot.config.intents = intents
        assert.equal(bot.sessionManager.getValidIntends(), 1 << 24)
    }
})

test('join requests dispatch once per level and keep verification data out of logs', async t => {
    const bot = createBot(t)
    const debug = t.mock.method(bot.logger, 'debug', () => {})
    const received = []
    for (const name of ['notice', 'notice.group', 'notice.group.join_request', 'notice.group.member', 'system']) {
        bot.on(name, e => received.push([name, e]))
    }
    const d = {
        group_openid: 'group', member_openid: 'member', join_request_id: 'private-id', bot: false,
        username: 'name', apply_at: '2026-08-05T16:21:40+08:00', apply_source: 'invited', invited_by: 'inviter',
        verify_info: { method: 'admin_review_qa', review_qa_list: [{ question: 'q', answer: 'private-answer' }] }
    }
    bot.receiver.session = bot.sessionManager
    await bot.receiver.handleMessage(JSON.stringify({ op: 0, t: 'GROUP_JOIN_REQUEST', id: 'event', d }))
    assert.deepEqual(received.map(([name]) => name), ['notice', 'notice.group', 'notice.group.join_request'])
    const event = received[2][1]
    assert.ok(event instanceof GroupJoinRequestNoticeEvent)
    assert.equal(event.bot, bot)
    assert.equal(event.is_bot, false)
    assert.equal(event.group_id, d.group_openid)
    assert.equal(event.user_id, d.member_openid)
    assert.equal(event.sub_type, 'join_request')
    assert.equal(event.event_id, 'event')
    assert.equal(event.join_request_id, d.join_request_id)
    assert.deepEqual(event.verify_info, d.verify_info)
    assert.equal(event.invited_by, d.invited_by)
    assert.doesNotMatch(JSON.stringify([event, debug.mock.calls.map(call => call.arguments)]), /private-id|private-answer/)
})

test('group notices preserve Unix seconds and separate member, user and union IDs', t => {
    const bot = createBot(t)
    const notices = []
    bot.on('notice.group', e => notices.push(e))
    const d = { group_openid: 'g', union_group_openid: 'union', member_openid: 'm', user_openid: 'u' }
    const time = 1795000000
    for (const t of ['GROUP_ADD_ROBOT', 'GROUP_DEL_ROBOT', 'GROUP_MSG_RECEIVE', 'GROUP_MSG_REJECT',
        'GROUP_MEMBER_ADD', 'GROUP_MEMBER_REMOVE']) {
        for (const timestamp of [time, time * 1000]) {
            bot.receiver.emit('packet', { op: 0, t, d: { ...d, timestamp } })
            const event = notices.at(-1)
            assert.equal(event.time, time)
            if (!t.startsWith('GROUP_MSG_')) assert.equal(event.union_group_openid, 'union')
            if (t === 'GROUP_MEMBER_REMOVE') {
                assert.equal(event.user_id, 'm')
                assert.equal(event.user_openid, 'u')
            }
        }
    }
    assert.equal(notices.length, 12)
})
