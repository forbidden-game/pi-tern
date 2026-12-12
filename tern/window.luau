-- Only an actual Pi listener can receive text. Never type into a terminal.
local function targets(cx, tab)
    local items = {}
    local runtime = tern.getenv('XDG_RUNTIME_DIR')
    if not runtime or not tab then return items end
    local dir = runtime .. '/pi-tern'
    if not tern.fs.exists(dir) then return items end
    for _, name in tern.fs.list(dir) do
        local id, pane, pid = name:match('^((%d+)%-(%d+)%-%x+)%.sock$')
        if id and tern.fs.exists('/proc/' .. pid) then
            local p = cx.session:pane(tonumber(pane))
            if p and p.kind == 'terminal' and p.tab == tab and not p.exited and not p.at_prompt then
                table.insert(items, {label = p.title, detail = '#' .. pane .. '  ' .. p.cwd, pane = p.pane, session = id})
            end
        end
    end
    return items
end

local function deliver(cx, tab, text)
    if #text > 30000 then return cx:toast('error', '选区过大，请缩小范围') end
    local function send(item, _, window)
        if not window or not item or window.session:tab_of(item.pane) ~= tab then return end
        tern.process.run({'/usr/bin/node', tern.plugin.dir .. '/client.mjs', 'quote', item.session},
            { stdin = text, timeout_ms = 2500 }, function(result, fresh)
                if not fresh then return end
                if result.status ~= 0 then return fresh:toast('error', 'Pi 会话已不可用') end
                local focused = fresh.session:focused()
                if focused and fresh.session:tab_of(item.pane) == tab and fresh.session:tab_of(focused) == tab then
                    fresh.layout:focus(item.pane)
                end
            end)
    end
    local items = targets(cx, tab)
    if #items == 0 then return cx:toast('info', '此标签页没有运行 Pi × Tern 的会话') end
    if #items == 1 then return send(items[1], nil, cx) end
    cx:pick({ items = items, placeholder = '引用到哪个 Pi 会话？' }):next(send)
end

local function fenced(text, language)
    local length = 3
    for run in text:gmatch('`+') do length = math.max(length, #run + 1) end
    local fence = string.rep('`', length)
    return fence .. language .. '\n' .. text .. '\n' .. fence .. '\n'
end

local function quote(cx)
    local pane = cx.session:focused()
    if not pane then return end
    local block = cx.session:read(pane, {lines = 1})
    if not block then return end
    local tab = cx.session:tab_of(pane)
    if block.kind == 'git' then
        local selected = cx.session:selection(pane, {max_chars = 24000})
        if not selected or selected.chars_clipped then return cx:toast('info', '请先选中一小段 diff 文本') end
        local path = block.open and block.open.path or ''
        return deliver(cx, tab, 'Git diff: ' .. (block.root or '') .. '/' .. path .. '\n' .. fenced(selected.text, 'diff'))
    end
    if block.kind ~= 'file' or not block.path then return cx:toast('info', '请在文件或 Git diff 中选取文本') end
    local path, selection = block.path, block.selection
    if not selection or selection.anchor == selection.head then
        local at = block.caret and (':' .. block.caret.line) or ''
        return deliver(cx, tab, path .. at .. '\n')
    end
    if block.selections ~= 1 or (block.size or 0) > 4194304 then
        return cx:toast('info', '请在 4 MiB 以内的文本文件中使用单个选区')
    end
    local a = math.min(selection.anchor, selection.head)
    local b = math.max(selection.anchor, selection.head)
    if b - a > 28000 then return cx:toast('info', '选区过大，请缩小范围') end
    -- Tern reports zero-based byte offsets; Luau strings use one-based bytes.
    cx.docs:read(path):next(function(doc, err, fresh)
        if not fresh then return end
        if err or not doc or b > #doc then return fresh:toast('error', '无法读取选区，请重新选择') end
        local current = fresh.session:read(pane, {lines = 1})
        if not current or current.path ~= path or not current.selection or current.selection.anchor ~= selection.anchor
            or current.selection.head ~= selection.head or fresh.session:focused() ~= pane then return end
        local text = doc:sub(a + 1, b):gsub('\r?\n$', '')
        local _, before = doc:sub(1, a):gsub('\n', '')
        local _, span = text:gsub('\n', '')
        local at = ':' .. (before + 1) .. (span > 0 and ('-' .. (before + span + 1)) or '')
        deliver(fresh, tab, path .. at .. '\n' .. fenced(text, ''))
    end)
end

tern.command({ id = 'quote', title = 'Pi: Quote selection', keys = {'ctrl+alt+l'}, run = quote })
tern.files.button({ id = 'quote', title = '引用到 Pi', icon = 'at', run = function(files, cx)
    local pane = cx.session:focused()
    if pane and #files.selection > 0 then
        deliver(cx, cx.session:tab_of(pane), table.concat(files.selection, '\n') .. '\n')
    end
end })
