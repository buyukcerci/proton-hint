--- Reads Valve's per-game Proton picks from Steam's own app records on disk.
---
--- There are two: the compatibility test in a game's own record, and a short
--- list in the record of Steam's compatibility tools that ties games to a tool.
--- That second record also says which numbered Proton is "Proton Stable" today.
---
--- Steam keeps them in appcache/appinfo.vdf, or since November 2026 in 256
--- files under appcache/appinfo/. Both layouts are described at
--- https://github.com/SteamDatabase/SteamAppInfo.
---
--- The single file can reach hundreds of megabytes, so it is never loaded whole:
--- the first lookup notes where each record starts, a lookup reads one record,
--- and answers are kept until the file changes.

local bit = require("bit")

local M = {}

local MAGIC_V40 = 0x07564428 -- keys written out in each record
local MAGIC_V41 = 0x07564429 -- keys are numbers into a table at the end
local MAGIC_V42 = 0x0756442A -- the same, split into 256 files

local V40_HEADER, V41_HEADER, V42_HEADER = 8, 16, 44
-- State, last update, token, two hashes and the change number sit between a
-- record's size field and its data.
local RECORD_META = 4 + 4 + 8 + 20 + 4 + 20
local HASH = 20
local MAX_DEPTH = 32

-- "Steam Play 2.0 Manifests", the record that holds Valve's list.
local MANIFESTS = 891390

local function u32(s, i)
    local a, b, c, d = s:byte(i, i + 3)
    if not d then error("record ends early", 0) end
    return a + b * 256 + c * 65536 + d * 16777216
end

local function i32(s, i)
    local n = u32(s, i)
    return n >= 2147483648 and n - 4294967296 or n
end

local function read(f, n)
    -- Lua sets the memory aside before it reads, so check a large size first. In a
    -- damaged file it can be anything up to 4 GB.
    if n > 65536 then
        local at = f:seek()
        local size = f:seek("end")
        f:seek("set", at)
        if n > size - at then error("file ends early", 0) end
    end
    local s = n == 0 and "" or f:read(n)
    if not s or #s < n then error("file ends early", 0) end
    return s
end

--- 32-bit multiply. A plain product would lose its low bits in a double.
local function mul32(a, b)
    a, b = bit.tobit(a) % 4294967296, bit.tobit(b) % 4294967296
    local low = a % 65536
    local high = (a - low) / 65536
    return bit.tobit((low * b + (high * b % 65536) * 65536) % 4294967296)
end

--- Which of the 256 files holds an app: the low byte of MurmurHash3's finalizer.
function M.shard_of(appid)
    local h = bit.tobit(appid)
    h = bit.bxor(h, bit.rshift(h, 16))
    h = mul32(h, 0x85EBCA6B)
    h = bit.bxor(h, bit.rshift(h, 13))
    h = mul32(h, 0xC2B2AE35)
    h = bit.bxor(h, bit.rshift(h, 16))
    return bit.band(h, 0xFF)
end

-- The path from a record's root to the values we want. Everything else in a
-- record is stepped over without building strings or tables for it.
local WANTED = {
    appinfo = { appid = true, common = { steam_deck_compatibility = {
        category = true,
        test_timestamp = true,
        configuration = { recommended_runtime = true },
    } } },
}
-- "*" stands for every name: the app ids in Valve's list, and Valve's own numbered Protons.
local WANTED_LIST = {
    appinfo = { appid = true, extended = {
        app_mappings = { ["*"] = { tool = true } },
        compat_tools = { ["*"] = { aliases = true } },
    } },
}
-- Steam's own numbered Protons, not the ones for ARM (proton_11_arm).
local NUMBERED = "^proton_(%d+)$"

local NAMES = {}
local function collect_names(tree)
    for name, below in pairs(tree) do
        NAMES[name] = true
        if type(below) == "table" then collect_names(below) end
    end
end
collect_names(WANTED)
collect_names(WANTED_LIST)

--- Numbers of the names above in a string table: { [12] = "common", ... }.
--- App ids and numbered Protons go into `ids`, when it is given.
local function wanted_numbers(s, count, ids)
    local out, pos = {}, 1
    for i = 0, count - 1 do
        local stop = s:find("\0", pos, true)
        if not stop then error("string table ends early", 0) end
        -- No wanted name is longer than 24 characters, so most need no string.
        if stop - pos <= 24 then
            local name = s:sub(pos, stop - 1):lower()
            if NAMES[name] then
                out[i] = name
            elseif ids and (name:find("^%d+$") or name:find(NUMBERED)) then
                ids[i] = name
            end
        end
        pos = stop + 1
    end
    return out
end

--- Walks binary KeyValues and keeps only what `wanted` names. `numbers` maps key
--- numbers to names, or is nil when names are written out.
local function walk(s, pos, numbers, wanted, out, depth)
    if depth > MAX_DEPTH then error("record nests too deep", 0) end
    while true do
        local kind = s:byte(pos)
        if not kind then error("record ends early", 0) end
        pos = pos + 1
        if kind == 8 or kind == 11 then return pos end

        local name
        if numbers then
            name = wanted and numbers[u32(s, pos)]
            pos = pos + 4
        else
            local stop = s:find("\0", pos, true)
            if not stop then error("record ends early", 0) end
            name = wanted and s:sub(pos, stop - 1):lower()
            pos = stop + 1
        end
        local want = name and (wanted[name] or wanted["*"])

        if kind == 0 then
            local below = type(want) == "table" and want or nil
            local inner = below and {} or nil
            pos = walk(s, pos, numbers, below, inner, depth + 1)
            if below then out[name] = inner end
        elseif kind == 1 then
            local stop = s:find("\0", pos, true)
            if not stop then error("record ends early", 0) end
            if want == true then out[name] = s:sub(pos, stop - 1) end
            pos = stop + 1
        elseif kind == 2 then
            if want == true then out[name] = i32(s, pos) end
            pos = pos + 4
        elseif kind == 3 or kind == 4 or kind == 6 then
            pos = pos + 4
        elseif kind == 7 or kind == 10 then
            pos = pos + 8
        else
            error("unknown value type " .. kind, 0)
        end
    end
end

--- v40 and v41: one file, records one after another. Lists where each starts, so
--- the file is walked once and later lookups go straight to their record.
local function open_single(f, magic, ids)
    local at = magic == MAGIC_V41 and V41_HEADER or V40_HEADER
    local records = {}
    f:seek("set", at)
    while true do
        local id = u32(read(f, 4), 1)
        if id == 0 then break end
        local size = u32(read(f, 4), 1)
        records[id] = { at + 8, size }
        at = at + 8 + size
        f:seek("set", at)
    end
    local numbers
    if magic == MAGIC_V41 then
        f:seek("set", 8)
        local offset = read(f, 8)
        f:seek("set", u32(offset, 1) + u32(offset, 5) * 4294967296)
        local count = u32(read(f, 4), 1)
        numbers = wanted_numbers(f:read("*a") or "", count, records[MANIFESTS] and ids)
    end
    return { records = records, numbers = numbers, skip = RECORD_META }
end

--- v42: header, index, string table, data.
local function open_shard(f, ids)
    f:seek("set", 0)
    local header = read(f, V42_HEADER)
    local number = u32(header, 9)
    local apps, index_size = u32(header, 17), u32(header, 21)
    local strings, strings_size = u32(header, 25), u32(header, 29)
    local index = read(f, index_size)
    local names = read(f, strings_size)
    local data = V42_HEADER + index_size + strings_size
    local records, pos = {}, 1
    for _ = 1, apps do
        local id = u32(index, pos)
        -- In a half-written index an id can be cut in two or appear twice, and then another is missing.
        if records[id] or M.shard_of(id) ~= number then error("index is damaged", 0) end
        records[id] = { data + u32(index, pos + 4), u32(index, pos + 8) }
        pos = pos + 16 + u32(index, pos + 12)
    end
    return { records = records, numbers = wanted_numbers(names, strings, records[MANIFESTS] and ids), skip = HASH }
end

--- What `wanted` names in an app's record, or nil when Steam knows nothing about the app.
---
--- Steam may be writing the file while we read it, and then a new index can point
--- into old data. So a record counts only when it is this app's and ends where it should.
local function read_record(f, opened, appid, wanted, numbers)
    local record = opened.records[appid]
    if not record then return nil end
    f:seek("set", record[1])
    local s, start = read(f, record[2]), opened.skip + 1
    if #s < start or (#s == start and s:byte(start) == 8) then return nil end
    local out = {}
    if walk(s, start, numbers, wanted, out, 0) ~= #s + 1 then error("record has the wrong length", 0) end
    local found = out.appinfo
    if not found or (found.appid and tonumber(found.appid) ~= appid) then error("record belongs to another app", 0) end
    return found
end

--- Valve's list: { [367520] = "proton-stable", ... }, and the tool "proton-stable" stands for.
local function read_list(f, opened, ids)
    local numbers = opened.numbers and setmetatable(ids, { __index = opened.numbers })
    local app = read_record(f, opened, MANIFESTS, WANTED_LIST, numbers)
    local extended = app and app.extended or {}
    local list, stable, newest = {}, nil, 0
    for id, entry in pairs(extended.app_mappings or {}) do
        if type(entry.tool) == "string" and entry.tool ~= "" and tonumber(id) then list[tonumber(id)] = entry.tool end
    end
    -- Valve moves this alias to a new Proton once it is no longer a beta.
    for name, entry in pairs(extended.compat_tools or {}) do
        local number = tonumber(name:match(NUMBERED))
        if number and number > newest and ("," .. (entry.aliases or "") .. ","):find(",proton-stable,", 1, true) then
            stable, newest = name, number
        end
    end
    return list, stable
end

local function open_file(f)
    local magic, ids = u32(read(f, 4), 1), {}
    local opened
    if magic == MAGIC_V42 then
        opened = open_shard(f, ids)
    elseif magic == MAGIC_V41 or magic == MAGIC_V40 then
        opened = open_single(f, magic, ids)
    else
        error(string.format("unknown format 0x%08X", magic), 0)
    end
    -- Read now, while the names in the string table are at hand. Trouble here
    -- says nothing about the games in the same file.
    if opened.records[MANIFESTS] then
        local ok, list, stable = pcall(read_list, f, opened, ids)
        if ok then opened.list, opened.stable = list, stable else opened.list_err = tostring(list) end
    end
    return opened
end

--- The file with an app's record, and an id that changes when Steam writes the file.
--- Without a file: nil, and whether Steam keeps records at all.
local function find_file(steam, appid, disk)
    local folder = steam .. "/appcache/appinfo"
    local shard, single = ("%s/appinfo_%02x.vdf"):format(folder, M.shard_of(appid)), folder .. ".vdf"
    local shard_id, shard_time = disk.stamp(shard)
    local single_id, single_time = disk.stamp(single)
    -- Steam deletes the single file after splitting it. Both exist when an older
    -- client ran later: it writes the single file and leaves the old pieces.
    if single_id and (not shard_id or (single_time or 0) > (shard_time or 0)) then return single, single_id end
    if shard_id then
        -- File times are whole seconds here. The header also has a checksum of the index,
        -- and with it of every record's change number.
        local f = io.open(shard, "rb")
        local header = f and f:read(V42_HEADER) or ""
        if f then f:close() end
        return shard, shard_id .. ":" .. header
    end
    return nil, disk.is_folder(folder)
end

-- What we know about each records file, until Steam writes it again.
local files = {}

--- Calls `use(f, opened)` with the file that has an app's record. `f` is nil when
--- `kept(opened)` says that nothing needs to be read.
---
--- @return any result what `use` returns, nil when there is no such file
--- @return string|nil err why nothing could be read
--- @return string source "kept", "record" (one record read), "file" (file listed first) or "none"
local function with_file(steam, appid, disk, kept, use)
    local path, id = find_file(steam, appid, disk)
    if not path then
        -- Steam writes no file for a piece without apps.
        return nil, not id and "app records not found" or nil, "none"
    end
    local opened = files[path]
    if opened and opened.id ~= id then opened = nil end
    if opened and kept(opened) then return use(nil, opened), nil, "kept" end

    local f = io.open(path, "rb")
    if not f then return nil, "app records not readable", "file" end
    local source = opened and "record" or "file"
    local ok, result = pcall(function()
        if not opened then
            opened = open_file(f)
            opened.id, opened.picks = id, {}
        end
        return use(f, opened)
    end)
    f:close()
    -- Steam may be halfway through writing the file. Forget it and try next time,
    -- also when only Valve's list in it could not be read.
    files[path] = ok and not opened.list_err and opened or nil
    if not ok then return nil, tostring(result), source end
    return result, nil, source
end

--- Valve's compatibility record for a game.
---
--- @param steam string Steam's folder
--- @param appid number
--- @param disk table { stamp = path -> a value that changes when the file does and the file's time, or nil
---     when there is no file, is_folder = path -> boolean }
--- @return table|nil pick { tool = string|nil, category = number, tested = number|nil }
--- @return string|nil err why nothing could be read; nil when Steam just has no record
--- @return string source see with_file
function M.valve_pick(steam, appid, disk)
    local pick, err, source = with_file(steam, appid, disk, function(opened)
        return opened.picks[appid] ~= nil
    end, function(f, opened)
        if not f then return opened.picks[appid] end
        local app = read_record(f, opened, appid, WANTED, opened.numbers)
        local compat = app and app.common and app.common.steam_deck_compatibility
        local tool = compat and compat.configuration and compat.configuration.recommended_runtime
        opened.picks[appid] = compat and {
            tool = type(tool) == "string" and tool ~= "" and tool or nil,
            category = tonumber(compat.category) or 0,
            tested = tonumber(compat.test_timestamp),
        } or false
        return opened.picks[appid]
    end)
    return pick or nil, err, source
end

--- The tool Valve's list ties a game to. Read once, until Steam changes the list.
---
--- @return string|nil tool
--- @return string|nil err
--- @return string|nil stable the tool that is Proton Stable today, "proton_11"
function M.listed_tool(steam, appid, disk)
    local opened, err = with_file(steam, MANIFESTS, disk, function() return true end, function(_, opened) return opened end)
    if not opened then return nil, err end
    return opened.list and opened.list[appid], opened.list_err, opened.stable
end

return M
